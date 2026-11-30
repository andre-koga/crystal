import Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import { getStripeClient } from "@/lib/billing/stripe-client";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const maxBodyBytes = 1024;
const cancelableStatuses = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);
const confirmationSchema = z
  .object({ confirmation: z.literal("DELETE") })
  .strict();

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

function isSameOrigin(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

async function readConfirmation(request: NextRequest) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
    return null;
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBodyBytes) return null;

  try {
    return confirmationSchema.safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
}

async function cancelCustomerSubscriptions(stripe: Stripe, customerId: string) {
  let startingAfter: string | undefined;

  while (true) {
    const params: Stripe.SubscriptionListParams = {
      customer: customerId,
      status: "all",
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    };
    const page = await stripe.subscriptions.list(params);

    for (const subscription of page.data) {
      if (cancelableStatuses.has(subscription.status)) {
        await stripe.subscriptions.cancel(subscription.id);
      }
    }

    if (!page.has_more) return;
    const lastSubscription = page.data.at(-1);
    if (!lastSubscription) throw new Error("Stripe returned an empty page.");
    startingAfter = lastSubscription.id;
  }
}

async function cancelKnownSubscriptions(
  stripe: Stripe,
  subscriptions: Array<{ stripe_subscription_id: string; status: string }>,
) {
  for (const storedSubscription of subscriptions) {
    const current = await stripe.subscriptions.retrieve(
      storedSubscription.stripe_subscription_id,
    );
    if (cancelableStatuses.has(current.status)) {
      await stripe.subscriptions.cancel(current.id);
    }
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }

  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to delete your account." }, 401);

  let confirmed: boolean | null;
  try {
    confirmed = await readConfirmation(request);
  } catch {
    confirmed = false;
  }
  if (confirmed === null) return json({ error: "Request is too large." }, 413);
  if (!confirmed) {
    return json({ error: 'Type "DELETE" to confirm account deletion.' }, 400);
  }

  try {
    const admin = createAdminClient();
    const [customerResult, subscriptionResult] = await Promise.all([
      admin
        .from("billing_customers")
        .select("stripe_customer_id")
        .eq("user_id", user.id)
        .maybeSingle(),
      admin
        .from("subscriptions")
        .select("stripe_subscription_id,status")
        .eq("user_id", user.id)
        .in("status", [...cancelableStatuses]),
    ]);

    if (customerResult.error || subscriptionResult.error) {
      reportServerError("account.billing_lookup_failed");
      return json(
        { error: "Could not verify billing. Your account was not deleted." },
        503,
      );
    }

    const customerId = customerResult.data?.stripe_customer_id;
    const subscriptions = subscriptionResult.data ?? [];
    if (customerId || subscriptions.length > 0) {
      let stripe: Stripe;
      try {
        stripe = getStripeClient();
      } catch {
        reportServerError("account.stripe_unavailable");
        return json(
          {
            error:
              "Could not cancel billing. Your account was not deleted; try again or contact support.",
          },
          503,
        );
      }

      try {
        if (customerId) {
          await cancelCustomerSubscriptions(stripe, customerId);
        } else {
          await cancelKnownSubscriptions(stripe, subscriptions);
        }
      } catch {
        reportServerError("account.stripe_cancel_failed");
        return json(
          {
            error:
              "Could not cancel billing. Your account was not deleted; try again or contact support.",
          },
          503,
        );
      }
    }

    const supabase = await createClient();
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });
    if (signOutError) {
      reportServerError("account.session_end_failed");
      return json(
        { error: "Could not end your session. Your account was not deleted." },
        503,
      );
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      reportServerError("account.auth_delete_failed");
      return json(
        { error: "Could not delete your account. Please try again." },
        503,
      );
    }

    return json({ deleted: true });
  } catch {
    reportServerError("account.delete_failed");
    return json(
      { error: "Could not delete your account. Please try again." },
      503,
    );
  }
}
