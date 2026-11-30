import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import { getEntitlements } from "@/lib/billing/entitlements";
import { reportServerError } from "@/lib/observability/safe-server-log";
import {
  getStripeClient,
  StripeConfigurationError,
} from "@/lib/billing/stripe-client";
import { createAdminClient } from "@/lib/supabase/admin";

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

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }

  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to manage billing." }, 401);
  if (process.env.PAYWALL_ENABLED?.toLowerCase() !== "true") {
    return json({ error: "Checkout is not enabled yet." }, 409);
  }

  const priceId = process.env.STRIPE_PRO_PRICE_ID;
  if (!priceId?.startsWith("price_")) {
    return json({ error: "Checkout is not configured yet." }, 503);
  }

  try {
    const entitlements = await getEntitlements(user.id);
    if (entitlements.plan === "pro") {
      return json({ error: "You already have an active plan." }, 409);
    }
  } catch {
    reportServerError("billing.checkout_failed");
    return json(
      { error: "Could not verify your plan. Try again shortly." },
      503,
    );
  }

  let stripe: ReturnType<typeof getStripeClient>;
  try {
    stripe = getStripeClient();
  } catch (error) {
    reportServerError("billing.checkout_failed");
    if (error instanceof StripeConfigurationError) {
      return json({ error: "Test-mode billing is not configured." }, 503);
    }
    return json({ error: "Could not start checkout." }, 503);
  }

  const admin = createAdminClient();
  const { data: existingSubscription, error: subscriptionLookupError } =
    await admin
      .from("subscriptions")
      .select("stripe_subscription_id")
      .eq("user_id", user.id)
      .in("status", [
        "active",
        "trialing",
        "past_due",
        "unpaid",
        "incomplete",
        "paused",
      ])
      .limit(1)
      .maybeSingle();
  if (subscriptionLookupError) {
    reportServerError("billing.checkout_failed");
    return json({ error: "Could not verify your current subscription." }, 503);
  }
  if (existingSubscription) {
    return json(
      { error: "Manage your current subscription in billing settings." },
      409,
    );
  }

  const { data: existingCustomer, error: customerLookupError } = await admin
    .from("billing_customers")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (customerLookupError) {
    reportServerError("billing.checkout_failed");
    return json({ error: "Could not start checkout." }, 503);
  }

  try {
    let customerId = existingCustomer?.stripe_customer_id ?? null;
    if (customerId) {
      const customer = await stripe.customers.retrieve(customerId);
      if ("deleted" in customer && customer.deleted) customerId = null;
    }

    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          ...(user.email ? { email: user.email } : {}),
          metadata: { supabase_user_id: user.id },
        },
        { idempotencyKey: `crystal-customer-${user.id}` },
      );
      customerId = customer.id;
      const { error: storeCustomerError } = await admin
        .from("billing_customers")
        .upsert(
          { user_id: user.id, stripe_customer_id: customerId },
          { onConflict: "user_id" },
        );
      if (storeCustomerError) {
        reportServerError("billing.checkout_failed");
        return json({ error: "Could not start checkout." }, 503);
      }
    }

    const origin = process.env.NEXT_PUBLIC_SITE_URL
      ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin
      : request.nextUrl.origin;
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: customerId,
        line_items: [{ price: priceId, quantity: 1 }],
        client_reference_id: user.id,
        metadata: { supabase_user_id: user.id },
        subscription_data: {
          metadata: { supabase_user_id: user.id },
        },
        success_url: `${origin}/settings/billing?checkout=success`,
        cancel_url: `${origin}/settings/billing?checkout=cancelled`,
      },
      {
        idempotencyKey: `crystal-checkout-${user.id}-${Math.floor(Date.now() / 60_000)}`,
      },
    );

    if (!session.url) return json({ error: "Could not start checkout." }, 503);
    return json({ url: session.url });
  } catch {
    // Never forward Stripe request details, which can contain customer metadata.
    reportServerError("billing.checkout_failed");
    return json({ error: "Could not start checkout. Try again shortly." }, 503);
  }
}
