import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertEntitlement, getEntitlements } from "./entitlements";

const mocks = vi.hoisted(() => ({ createAdminClient: vi.fn() }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

const userId = "aaaaaaaa-0000-4000-8000-000000000001";

function makeAdmin(options?: {
  subscription?: {
    status: string;
    price_id: string | null;
    current_period_end: string | null;
  } | null;
  usage?: number;
  usageError?: boolean;
}) {
  const subscriptionQuery = {
    select: vi.fn(() => subscriptionQuery),
    eq: vi.fn(() => subscriptionQuery),
    in: vi.fn(() => subscriptionQuery),
    order: vi.fn(() => subscriptionQuery),
    limit: vi.fn(() => subscriptionQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.subscription ?? null,
      error: null,
    })),
  };
  const usageQuery = {
    select: vi.fn(() => usageQuery),
    eq: vi.fn(() => usageQuery),
    gte: vi.fn(() => usageQuery),
    then: (
      resolve: (value: { count: number | null; error: unknown }) => unknown,
    ) =>
      Promise.resolve({
        count: options?.usageError ? null : (options?.usage ?? 0),
        error: options?.usageError ? new Error("database details") : null,
      }).then(resolve),
  };
  return {
    client: {
      from: vi.fn((table: string) =>
        table === "subscriptions" ? subscriptionQuery : usageQuery,
      ),
    },
    subscriptionQuery,
    usageQuery,
  };
}

describe("entitlements", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    mocks.createAdminClient.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("keeps the paywall permissive by default", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "false");
    const result = await getEntitlements(userId);

    expect(result).toEqual({
      plan: "free",
      limits: {
        "topic.create": 25,
        "thread.create": 20,
        "message.create": 100,
      },
      enforced: false,
    });
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("logs bypassed checks without logging a user id", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "false");

    await expect(
      assertEntitlement(userId, "topic.create"),
    ).resolves.toBeUndefined();

    expect(console.info).toHaveBeenCalledWith("[crystal:entitlement]", {
      action: "topic.create",
      plan: "free",
      enforcement: "off",
      outcome: "bypassed",
      limit: 25,
    });
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(
      userId,
    );
  });

  it("allows free-plan usage below the provisional limit", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    const admin = makeAdmin({ usage: 24 });
    mocks.createAdminClient.mockReturnValue(admin.client);

    await expect(
      assertEntitlement(userId, "topic.create"),
    ).resolves.toBeUndefined();
    expect(admin.client.from).toHaveBeenCalledWith("subscriptions");
    expect(admin.client.from).toHaveBeenCalledWith("topics");
    expect(console.info).toHaveBeenCalledWith(
      "[crystal:entitlement]",
      expect.objectContaining({ outcome: "allowed", usage: 24, limit: 25 }),
    );
  });

  it("blocks a free user who has reached the provisional limit", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    mocks.createAdminClient.mockReturnValue(makeAdmin({ usage: 25 }).client);

    await expect(
      assertEntitlement(userId, "topic.create"),
    ).rejects.toMatchObject({
      name: "EntitlementError",
      status: 402,
      message: expect.stringContaining("free-plan topic limit"),
    });
    expect(console.info).toHaveBeenCalledWith(
      "[crystal:entitlement]",
      expect.objectContaining({ outcome: "denied", usage: 25, limit: 25 }),
    );
  });

  it("allows active subscribers without applying free limits", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_crystal_test");
    const admin = makeAdmin({
      subscription: {
        status: "active",
        price_id: "price_crystal_test",
        current_period_end: "2999-01-01T00:00:00.000Z",
      },
    });
    mocks.createAdminClient.mockReturnValue(admin.client);

    const entitlements = await getEntitlements(userId);
    expect(entitlements.plan).toBe("pro");
    await expect(
      assertEntitlement(userId, "topic.create"),
    ).resolves.toBeUndefined();
  });

  it("treats expired subscriptions as free", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_crystal_test");
    const admin = makeAdmin({
      subscription: {
        status: "active",
        price_id: "price_crystal_test",
        current_period_end: "2000-01-01T00:00:00.000Z",
      },
    });
    mocks.createAdminClient.mockReturnValue(admin.client);

    expect((await getEntitlements(userId)).plan).toBe("free");
  });

  it("does not grant Pro for an unconfigured or different Stripe price", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    const admin = makeAdmin({
      subscription: {
        status: "active",
        price_id: "price_not_crystal",
        current_period_end: "2999-01-01T00:00:00.000Z",
      },
    });
    mocks.createAdminClient.mockReturnValue(admin.client);

    expect((await getEntitlements(userId)).plan).toBe("free");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_not_crystal");
    expect((await getEntitlements(userId)).plan).toBe("pro");
  });

  it("fails closed when an active subscription has no period end", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_crystal_test");
    mocks.createAdminClient.mockReturnValue(
      makeAdmin({
        subscription: {
          status: "active",
          price_id: "price_crystal_test",
          current_period_end: null,
        },
      }).client,
    );

    expect((await getEntitlements(userId)).plan).toBe("free");
  });

  it("fails closed if plan usage cannot be checked", async () => {
    vi.stubEnv("PAYWALL_ENABLED", "true");
    mocks.createAdminClient.mockReturnValue(
      makeAdmin({ usageError: true }).client,
    );

    await expect(
      assertEntitlement(userId, "thread.create"),
    ).rejects.toMatchObject({
      name: "EntitlementError",
      status: 503,
    });
  });
});
