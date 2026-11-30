import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import {
  getStripeClient,
  StripeConfigurationError,
} from "@/lib/billing/stripe-client";
import { reportServerError } from "@/lib/observability/safe-server-log";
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

  const admin = createAdminClient();
  const { data: customer, error } = await admin
    .from("billing_customers")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    reportServerError("billing.portal_failed");
    return json({ error: "Could not load billing settings." }, 503);
  }
  if (!customer) return json({ error: "No billing account was found." }, 404);

  try {
    const stripe = getStripeClient();
    const origin = process.env.NEXT_PUBLIC_SITE_URL
      ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin
      : request.nextUrl.origin;
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.stripe_customer_id,
      return_url: `${origin}/settings/billing`,
    });
    return json({ url: session.url });
  } catch (error) {
    reportServerError("billing.portal_failed");
    if (error instanceof StripeConfigurationError) {
      return json({ error: "Stripe billing is not configured." }, 503);
    }
    return json({ error: "Could not open billing settings." }, 503);
  }
}
