import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getStripeClient: vi.fn(),
  createAdminClient: vi.fn(),
  stripe: { billingPortal: { sessions: { create: vi.fn() } } },
}));

vi.mock("@/lib/auth/dal", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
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
  return new NextRequest("http://localhost/api/stripe/portal", {
    method: "POST",
    headers: { origin: "http://localhost", ...headers },
  });
}

function makeAdmin(customer: { stripe_customer_id: string } | null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({ data: customer, error: null })),
  };
  return { db: { from: vi.fn(() => query) }, query };
}

describe("Stripe billing portal API", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_crystal");
    mocks.getAuthenticatedUser.mockResolvedValue(user);
    mocks.getStripeClient.mockReturnValue(mocks.stripe);
    mocks.stripe.billingPortal.sessions.create.mockResolvedValue({
      url: "https://billing.stripe.com/p/session_test_1",
    });
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("creates a portal session for only the signed-in user's customer", async () => {
    const admin = makeAdmin({ stripe_customer_id: "cus_saved" });
    mocks.createAdminClient.mockReturnValue(admin.db);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://billing.stripe.com/p/session_test_1",
    });
    expect(admin.db.from).toHaveBeenCalledWith("billing_customers");
    expect(admin.query.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(mocks.stripe.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_saved",
      return_url: "http://localhost/settings/billing",
    });
  });

  it("rejects cross-origin requests before authentication", async () => {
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

  it("does not open a portal for a user without a Stripe customer", async () => {
    mocks.createAdminClient.mockReturnValue(makeAdmin(null).db);

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(mocks.getStripeClient).not.toHaveBeenCalled();
  });
});
