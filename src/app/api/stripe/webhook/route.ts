import Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import {
  getStripeClient,
  StripeConfigurationError,
} from "@/lib/billing/stripe-client";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { createAdminClient } from "@/lib/supabase/admin";

const subscriptionEventTypes = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "customer.subscription.pending_update_applied",
  "customer.subscription.pending_update_expired",
]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

function getPriceId(item: Stripe.SubscriptionItem) {
  return typeof item.price === "string" ? item.price : item.price.id;
}

function subscriptionPriceId(subscription: Stripe.Subscription) {
  const items = subscription.items.data;
  const expectedPriceId = process.env.STRIPE_PRO_PRICE_ID;
  const matchingItem = expectedPriceId
    ? items.find((item) => getPriceId(item) === expectedPriceId)
    : undefined;
  const item = matchingItem ?? items[0];
  return item ? getPriceId(item) : null;
}

function subscriptionPeriodEnd(subscription: Stripe.Subscription) {
  const items = subscription.items.data;
  const expectedPriceId = process.env.STRIPE_PRO_PRICE_ID;
  const relevantItems = expectedPriceId
    ? items.filter((item) => getPriceId(item) === expectedPriceId)
    : items;
  const periods = relevantItems
    .map((item) => item.current_period_end)
    .filter((value) => Number.isFinite(value) && value > 0);

  if (periods.length === 0) return null;
  return new Date(Math.max(...periods) * 1000).toISOString();
}

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return json({ error: "Missing Stripe signature." }, 400);

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return json({ error: "Stripe webhook is not configured." }, 503);
  }

  let stripe: ReturnType<typeof getStripeClient>;
  try {
    stripe = getStripeClient();
  } catch (error) {
    if (error instanceof StripeConfigurationError) {
      return json({ error: "Test-mode Stripe is not configured." }, 503);
    }
    return json({ error: "Could not process the Stripe event." }, 503);
  }

  let event: Stripe.Event;
  try {
    const rawBody = await request.text();
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return json({ error: "Invalid Stripe webhook signature." }, 400);
  }

  if (event.livemode) {
    return json({ error: "Live Stripe events are disabled." }, 403);
  }

  if (!subscriptionEventTypes.has(event.type)) {
    return json({ received: true });
  }

  try {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer?.id;
    if (!customerId) {
      return json({ error: "Invalid subscription event." }, 400);
    }

    const { error } = await createAdminClient().rpc(
      "sync_stripe_subscription",
      {
        p_event_id: event.id,
        p_event_type: event.type,
        p_event_created: event.created,
        p_customer_id: customerId,
        p_subscription_id: subscription.id,
        p_status: subscription.status,
        p_price_id: subscriptionPriceId(subscription) ?? "",
        p_current_period_end: subscriptionPeriodEnd(subscription) ?? "",
        p_cancel_at_period_end: subscription.cancel_at_period_end,
      },
    );

    if (error) {
      reportServerError("billing.webhook_sync_failed");
      return json({ error: "Could not save the subscription update." }, 503);
    }
    return json({ received: true });
  } catch {
    // Do not expose database, Stripe, or customer details to the webhook caller.
    reportServerError("billing.webhook_sync_failed");
    return json({ error: "Could not save the subscription update." }, 503);
  }
}
