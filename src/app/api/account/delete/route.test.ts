import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
  getStripeClient: vi.fn(),
  signOut: vi.fn(),
  stripe: {
    subscriptions: { list: vi.fn(), retrieve: vi.fn(), cancel: vi.fn() },
  },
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
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const user = { id: "user-1", email: "learner@example.com" };

function request(
  body: unknown = { confirmation: "DELETE" },
  headers: Record<string, string> = {},
) {
  return new NextRequest("http://localhost/api/account/delete", {
    method: "POST",
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makeAdmin(options?: {
  customer?: { stripe_customer_id: string } | null;
  customerError?: Error | null;
  subscriptions?: Array<{ stripe_subscription_id: string; status: string }>;
  subscriptionError?: Error | null;
  deleteError?: Error | null;
  onDelete?: () => void;
}) {
  const customerQuery = {
    select: vi.fn(() => customerQuery),
    eq: vi.fn(() => customerQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.customer ?? null,
      error: options?.customerError ?? null,
    })),
  };
  const subscriptionQuery = {
    select: vi.fn(() => subscriptionQuery),
    eq: vi.fn(() => subscriptionQuery),
    in: vi.fn(() => subscriptionQuery),
    then: (
      resolve: (value: {
        data: Array<{ stripe_subscription_id: string; status: string }> | null;
        error: Error | null;
      }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) =>
      Promise.resolve({
        data: options?.subscriptions ?? [],
        error: options?.subscriptionError ?? null,
      }).then(resolve, reject),
  };
  const deleteUser = vi.fn(async () => {
    options?.onDelete?.();
    return { data: { user }, error: options?.deleteError ?? null };
  });
  const admin = {
    from: vi.fn((table: string) =>
      table === "billing_customers" ? customerQuery : subscriptionQuery,
    ),
    auth: { admin: { deleteUser } },
  };
  return { admin, customerQuery, subscriptionQuery, deleteUser };
}

describe("account deletion API", () => {
  beforeEach(() => {
    mocks.getAuthenticatedUser.mockResolvedValue(user);
    mocks.createClient.mockResolvedValue({
      auth: { signOut: mocks.signOut },
    });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.getStripeClient.mockReturnValue(mocks.stripe);
    mocks.stripe.subscriptions.list.mockResolvedValue({
      data: [],
      has_more: false,
    });
    mocks.stripe.subscriptions.retrieve.mockImplementation(
      async (id: string) => ({
        id,
        status: "past_due",
      }),
    );
    mocks.stripe.subscriptions.cancel.mockResolvedValue({
      id: "sub_test",
      status: "canceled",
    });
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("cancels every open Stripe subscription before deleting the auth user", async () => {
    const order: string[] = [];
    const admin = makeAdmin({
      customer: { stripe_customer_id: "cus_test" },
      subscriptions: [
        { stripe_subscription_id: "sub_cached", status: "active" },
      ],
      onDelete: () => order.push("delete-user"),
    });
    mocks.createAdminClient.mockReturnValue(admin.admin);
    mocks.stripe.subscriptions.list.mockResolvedValue({
      data: [
        { id: "sub_active", status: "active" },
        { id: "sub_trial", status: "trialing" },
        { id: "sub_cancelled", status: "canceled" },
      ],
      has_more: false,
    });
    mocks.stripe.subscriptions.cancel.mockImplementation(async (id: string) => {
      order.push(`cancel:${id}`);
      return { id, status: "canceled" };
    });
    mocks.signOut.mockImplementation(async () => {
      order.push("sign-out");
      return { error: null };
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(mocks.stripe.subscriptions.list).toHaveBeenCalledWith({
      customer: "cus_test",
      status: "all",
      limit: 100,
    });
    expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledTimes(2);
    expect(order).toEqual([
      "cancel:sub_active",
      "cancel:sub_trial",
      "sign-out",
      "delete-user",
    ]);
    expect(admin.deleteUser).toHaveBeenCalledWith(user.id);
  });

  it("does not require Stripe when the user has never had a billing record", async () => {
    const admin = makeAdmin();
    mocks.createAdminClient.mockReturnValue(admin.admin);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.getStripeClient).not.toHaveBeenCalled();
    expect(admin.deleteUser).toHaveBeenCalledWith(user.id);
  });

  it("cancels subscriptions from the user's database rows if the customer mapping is absent", async () => {
    const admin = makeAdmin({
      subscriptions: [
        { stripe_subscription_id: "sub_cached", status: "past_due" },
      ],
    });
    mocks.createAdminClient.mockReturnValue(admin.admin);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledWith(
      "sub_cached",
    );
    expect(admin.deleteUser).toHaveBeenCalledWith(user.id);
  });

  it("does not delete the auth user when Stripe cannot cancel billing", async () => {
    const admin = makeAdmin({ customer: { stripe_customer_id: "cus_test" } });
    mocks.createAdminClient.mockReturnValue(admin.admin);
    mocks.stripe.subscriptions.list.mockRejectedValue(
      new Error("private Stripe details"),
    );

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toContain("Your account was not deleted");
    expect(JSON.stringify(body)).not.toContain("private Stripe details");
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it("does not delete the auth user if Supabase rejects the deletion", async () => {
    const admin = makeAdmin({ deleteError: new Error("private auth details") });
    mocks.createAdminClient.mockReturnValue(admin.admin);

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({
      error: "Could not delete your account. Please try again.",
    });
    expect(JSON.stringify(body)).not.toContain("private auth details");
  });

  it("does not delete the auth user if the current session cannot be ended", async () => {
    const admin = makeAdmin();
    mocks.createAdminClient.mockReturnValue(admin.admin);
    mocks.signOut.mockResolvedValue({ error: new Error("session error") });

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toContain("account was not deleted");
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before authenticating", async () => {
    const response = await POST(
      request(
        { confirmation: "DELETE" },
        {
          origin: "https://attacker.example",
          "sec-fetch-site": "cross-site",
        },
      ),
    );

    expect(response.status).toBe(403);
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("requires an explicit DELETE confirmation before querying billing", async () => {
    mocks.createAdminClient.mockReturnValue(makeAdmin().admin);

    const response = await POST(request({ confirmation: "delete" }));

    expect(response.status).toBe(400);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);

    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("rejects an oversized confirmation body", async () => {
    const response = await POST(request("x".repeat(1025)));

    expect(response.status).toBe(413);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });
});
