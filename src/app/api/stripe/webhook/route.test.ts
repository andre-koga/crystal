import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import Stripe from "stripe";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getStripeClient: vi.fn(),
  createAdminClient: vi.fn(),
  rpc: vi.fn(),
  stripe: { webhooks: { constructEvent: vi.fn() } },
}));

vi.mock("@/lib/billing/stripe-client", () => ({
  getStripeClient: mocks.getStripeClient,
  StripeConfigurationError: class StripeConfigurationError extends Error {},
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

function makeEvent(
  type = "customer.subscription.updated",
  overrides: Record<string, unknown> = {},
) {
  return {
    id: "evt_test_1",
    object: "event",
    api_version: "2025-06-30.basil",
    type,
    created: 1_900_000_000,
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    data: {
      object: {
        object: "subscription",
        id: "sub_test_1",
        customer: "cus_test_1",
        status: "active",
        cancel_at_period_end: false,
        items: {
          data: [
            {
              price: { id: "price_crystal_test" },
              current_period_end: 1_950_000_000,
            },
          ],
        },
        ...overrides,
      },
    },
  };
}

function request(body = '{ "signed": true }') {
  return new NextRequest("http://localhost/api/stripe/webhook", {
    method: "POST",
    headers: {
      "stripe-signature": "sig_test_1",
      "content-type": "application/json",
    },
    body,
  });
}

describe("Stripe webhook API", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_crystal");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_crystal");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_crystal_test");
    mocks.getStripeClient.mockReturnValue(mocks.stripe);
    mocks.stripe.webhooks.constructEvent.mockReturnValue(makeEvent());
    mocks.createAdminClient.mockReturnValue({ rpc: mocks.rpc });
    mocks.rpc.mockResolvedValue({ data: true, error: null });
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("verifies the unparsed body and syncs subscription data atomically", async () => {
    const rawBody = '{ "payload" : "must remain exact" }';
    const response = await POST(request(rawBody));

    expect(response.status).toBe(200);
    expect(mocks.stripe.webhooks.constructEvent).toHaveBeenCalledWith(
      rawBody,
      "sig_test_1",
      "whsec_test_crystal",
    );
    expect(mocks.rpc).toHaveBeenCalledWith("sync_stripe_subscription", {
      p_event_id: "evt_test_1",
      p_event_type: "customer.subscription.updated",
      p_event_created: 1_900_000_000,
      p_customer_id: "cus_test_1",
      p_subscription_id: "sub_test_1",
      p_status: "active",
      p_price_id: "price_crystal_test",
      p_current_period_end: new Date(1_950_000_000 * 1000).toISOString(),
      p_cancel_at_period_end: false,
    });
  });

  it("accepts a cryptographically valid Stripe test signature", async () => {
    const stripe = new Stripe("sk_test_crystal");
    const rawBody = JSON.stringify(makeEvent());
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: rawBody,
      secret: "whsec_test_crystal",
    });
    mocks.getStripeClient.mockReturnValue(stripe);
    const signedRequest = new NextRequest(
      "http://localhost/api/stripe/webhook",
      {
        method: "POST",
        headers: {
          "stripe-signature": signature,
          "content-type": "application/json",
        },
        body: rawBody,
      },
    );

    const response = await POST(signedRequest);

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });

  it("rejects missing signatures before contacting Stripe", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/stripe/webhook", {
        method: "POST",
        body: "{}",
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.getStripeClient).not.toHaveBeenCalled();
  });

  it("fails closed when the webhook secret is not configured", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(mocks.stripe.webhooks.constructEvent).not.toHaveBeenCalled();
  });

  it("rejects invalid signatures without writing data", async () => {
    mocks.stripe.webhooks.constructEvent.mockImplementation(() => {
      throw new Error("signature details");
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).not.toContain(
      "signature details",
    );
  });

  it("rejects live-mode events even if a webhook secret was misconfigured", async () => {
    mocks.stripe.webhooks.constructEvent.mockReturnValue({
      ...makeEvent(),
      livemode: true,
    });

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("acknowledges unrelated Stripe events without changing subscriptions", async () => {
    mocks.stripe.webhooks.constructEvent.mockReturnValue(
      makeEvent("customer.created"),
    );

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns a retryable error when the transactional database sync fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("db details") });

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("db details");
  });

  it("stores the configured Crystal price when it is not the first line item", async () => {
    mocks.stripe.webhooks.constructEvent.mockReturnValue(
      makeEvent("customer.subscription.created", {
        items: {
          data: [
            {
              price: { id: "price_other" },
              current_period_end: 1_940_000_000,
            },
            {
              price: { id: "price_crystal_test" },
              current_period_end: 1_950_000_000,
            },
          ],
        },
      }),
    );

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "sync_stripe_subscription",
      expect.objectContaining({
        p_price_id: "price_crystal_test",
        p_current_period_end: new Date(1_950_000_000 * 1000).toISOString(),
      }),
    );
  });

  it("passes empty sentinels when subscription items have no configured price or period", async () => {
    mocks.stripe.webhooks.constructEvent.mockReturnValue(
      makeEvent("customer.subscription.updated", { items: { data: [] } }),
    );

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "sync_stripe_subscription",
      expect.objectContaining({
        p_price_id: "",
        p_current_period_end: "",
      }),
    );
  });
});
