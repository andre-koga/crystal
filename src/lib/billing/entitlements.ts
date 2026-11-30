import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export type EntitlementAction =
  "topic.create" | "thread.create" | "message.create";
export type Plan = "free" | "pro";
export type PlanLimits = Record<EntitlementAction, number | null>;

// Provisional ceilings for preview testing only. Pricing and final free-plan
// allowances are a business decision and must be set before the paywall ships.
export const FREE_PLAN_LIMITS: PlanLimits = {
  "topic.create": 25,
  "thread.create": 20,
  "message.create": 100,
};

export const PRO_PLAN_LIMITS: PlanLimits = {
  "topic.create": null,
  "thread.create": null,
  "message.create": null,
};

export class EntitlementError extends Error {
  constructor(
    message: string,
    readonly status: 402 | 503 = 402,
  ) {
    super(message);
    this.name = "EntitlementError";
  }
}

export type Entitlements = {
  plan: Plan;
  limits: PlanLimits;
  enforced: boolean;
};

function isPaywallEnabled() {
  return process.env.PAYWALL_ENABLED?.toLowerCase() === "true";
}

function logCheck(
  action: EntitlementAction,
  entitlements: Entitlements,
  outcome: "bypassed" | "allowed" | "denied",
  usage?: number,
) {
  // Deliberately omit user IDs, message content and provider data from logs.
  console.info("[crystal:entitlement]", {
    action,
    plan: entitlements.plan,
    enforcement: entitlements.enforced ? "on" : "off",
    outcome,
    limit: entitlements.limits[action],
    ...(usage === undefined ? {} : { usage }),
  });
}

export async function getEntitlements(userId: string): Promise<Entitlements> {
  if (!isPaywallEnabled()) {
    return { plan: "free", limits: FREE_PLAN_LIMITS, enforced: false };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("subscriptions")
    .select("status,price_id,current_period_end")
    .eq("user_id", userId)
    .eq("price_id", process.env.STRIPE_PRO_PRICE_ID ?? "")
    .in("status", ["active", "trialing"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new EntitlementError(
      "Could not verify your plan. Please try again.",
      503,
    );
  }

  const expectedPriceId = process.env.STRIPE_PRO_PRICE_ID;
  const periodEnd = data?.current_period_end
    ? Date.parse(data.current_period_end)
    : Number.NaN;
  const hasPro =
    !!data &&
    !!expectedPriceId &&
    data.price_id === expectedPriceId &&
    (data.status === "active" || data.status === "trialing") &&
    Number.isFinite(periodEnd) &&
    periodEnd > Date.now();

  return {
    plan: hasPro ? "pro" : "free",
    limits: hasPro ? PRO_PLAN_LIMITS : FREE_PLAN_LIMITS,
    enforced: true,
  };
}

async function getUsage(userId: string, action: EntitlementAction) {
  const admin = createAdminClient();
  let query;

  switch (action) {
    case "topic.create":
      query = admin
        .from("topics")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      break;
    case "thread.create":
      query = admin
        .from("threads")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      break;
    case "message.create": {
      const now = new Date();
      const monthStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      ).toISOString();
      query = admin
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("role", "user")
        .gte("created_at", monthStart);
      break;
    }
  }

  const { count, error } = await query;
  if (error || count === null) {
    throw new EntitlementError(
      "Could not verify your usage. Please try again.",
      503,
    );
  }
  return count;
}

const limitMessages: Record<EntitlementAction, string> = {
  "topic.create":
    "You reached the current free-plan topic limit. Upgrade to add more topics.",
  "thread.create":
    "You reached the current free-plan thread limit. Upgrade to start more threads.",
  "message.create":
    "You reached the current free-plan message limit. Upgrade to keep learning.",
};

export async function assertEntitlement(
  userId: string,
  action: EntitlementAction,
) {
  const entitlements = await getEntitlements(userId);

  if (!entitlements.enforced) {
    logCheck(action, entitlements, "bypassed");
    return;
  }
  if (entitlements.plan === "pro") {
    logCheck(action, entitlements, "allowed");
    return;
  }

  const limit = entitlements.limits[action];
  if (limit === null) {
    logCheck(action, entitlements, "allowed");
    return;
  }

  const usage = await getUsage(userId, action);
  if (usage >= limit) {
    logCheck(action, entitlements, "denied", usage);
    throw new EntitlementError(limitMessages[action]);
  }

  logCheck(action, entitlements, "allowed", usage);
}
