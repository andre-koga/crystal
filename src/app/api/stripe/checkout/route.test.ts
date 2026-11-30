import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getEntitlements: vi.fn(),
  getStripeClient: vi.fn(),
  createAdminClient: vi.fn(),
  stripe: {
    customers: { retrieve: vi.fn(), create: vi.fn() },
    checkout: { sessions: { create: vi.fn() } },
  },
}));

vi.mock("@/lib/auth/dal", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
}));
vi.mock("@/lib/billing/entitlements", () => ({
  getEntitlements: mocks.getEntitlements,
}));
vi.mock("@/lib/billing/stripe-client", () => ({
  getStripeClient: mocks.getStripeClient,
  StripeConfigurationError: class StripeConfigurationError extends Error {},
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

const user = { id: "user-1", email: "learner@example.com" };

function request(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/stripe/checkout", {
    method: "POST",
    headers: { origin: "http://localhost", ...headers },
  });
}

function makeAdmin(options?: {
  existingSubscription?: { stripe_subscription_id: string } | null;
  customer?: { stripe_customer_id: string } | null;
  lookupError?: Error | null;
  upsertError?: Error | null;
}) {
  const results = [
    options?.existingSubscription ?? null,
    options?.customer ?? null,
  ];
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    limit: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({
      data: results.shift() ?? null,
      error: options?.lookupError ?? null,
    })),
    upsert: vi.fn(async () => ({ error: options?.upsertError ?? null })),
  };
  return { db: { from: vi.fn(() => query) }, query };
}

describe("Stripe Checkout API", () => {
  beforeEach(() => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_crystal");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_crystal_test");
    mocks.getAuthenticatedUser.mockResolvedValue(user);
    mocks.getEntitlements.mockResolvedValue({ plan: "free" });
    mocks.getStripeClient.mockReturnValue(mocks.stripe);
    mocks.stripe.customers.retrieve.mockResolvedValue({
      id: "cus_test_1",
      deleted: false,
    });
    mocks.stripe.customers.create.mockResolvedValue({ id: "cus_test_1" });
    mocks.stripe.checkout.sessions.create.mockResolvedValue({
      url: "https://checkout.stripe.com/c/pay_test_1",
    });
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("creates a test Checkout session and stores the owner-scoped customer", async () => {
    const admin = makeAdmin();
    mocks.createAdminClient.mockReturnValue(admin.db);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://checkout.stripe.com/c/pay_test_1",
    });
    expect(mocks.stripe.customers.create).toHaveBeenCalledWith(
      {
        email: user.email,
        metadata: { supabase_user_id: user.id },
      },
      { idempotencyKey: `crystal-customer-${user.id}` },
    );
    expect(admin.query.upsert).toHaveBeenCalledWith(
      { user_id: user.id, stripe_customer_id: "cus_test_1" },
      { onConflict: "user_id" },
    );
    expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "subscription",
        customer: "cus_test_1",
        line_items: [{ price: "price_crystal_test", quantity: 1 }],
        client_reference_id: user.id,
        metadata: { supabase_user_id: user.id },
        subscription_data: { metadata: { supabase_user_id: user.id } },
        success_url: "http://localhost/settings/billing?checkout=success",
        cancel_url: "http://localhost/settings/billing?checkout=cancelled",
      }),
      expect.objectContaining({
        idempotencyKey: expect.stringMatching(
          new RegExp(`^crystal-checkout-${user.id}-\\d+$`),
        ),
      }),
    );
  });

  it("reuses an existing Stripe customer for the signed-in user", async () => {
    const admin = makeAdmin({ customer: { stripe_customer_id: "cus_saved" } });
    mocks.createAdminClient.mockReturnValue(admin.db);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.stripe.customers.retrieve).toHaveBeenCalledWith("cus_saved");
    expect(mocks.stripe.customers.create).not.toHaveBeenCalled();
    expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "cus_saved" }),
      expect.anything(),
    );
  });

  it("rejects cross-origin requests before authenticating", async () => {
    const response = await POST(
      request({
        origin: "https://attacker.example",
        "sec-fetch-site": "cross-site",
      }),
    );

    expect(response.status).toBe(403);
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);

    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("does not create Checkout while the paywall is disabled", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "false");

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.getStripeClient).not.toHaveBeenCalled();
  });

  it("does not start Checkout for a user who already has Pro", async () => {
    mocks.getEntitlements.mockResolvedValue({ plan: "pro" });

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("routes users with an existing pending or past-due subscription to billing settings", async () => {
    const admin = makeAdmin({
      existingSubscription: { stripe_subscription_id: "sub_past_due" },
    });
    mocks.createAdminClient.mockReturnValue(admin.db);

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("fails safely when the price is not configured", async () => {
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "");

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("does not create Checkout when the customer mapping cannot be saved", async () => {
    const admin = makeAdmin({ upsertError: new Error("database details") });
    mocks.createAdminClient.mockReturnValue(admin.db);

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain(
      "database details",
    );
    expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });
});
