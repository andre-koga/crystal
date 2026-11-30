import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { BillingManager } from "./billing-manager";

type Props = {
  searchParams: Promise<{ checkout?: string }>;
};

export const metadata = { title: "Billing · Crystal" };

async function BillingSettings({ searchParams }: Props) {
  const user = await requireUser();
  const supabase = await createClient();
  const [
    { data: customer, error: customerError },
    { data: subscriptions, error },
  ] = await Promise.all([
    supabase
      .from("billing_customers")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("subscriptions")
      .select(
        "status,price_id,current_period_end,cancel_at_period_end,updated_at",
      )
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(10),
  ]);

  if (customerError || error) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load your billing settings. Refresh the page and try again.
      </p>
    );
  }

  const configuredPriceId = process.env.STRIPE_PRO_PRICE_ID;
  const proSubscription = subscriptions?.find(
    (subscription) =>
      subscription.price_id === configuredPriceId &&
      (subscription.status === "active" ||
        subscription.status === "trialing") &&
      !!subscription.current_period_end,
  );
  const subscriptionNeedingManagement = subscriptions?.find((subscription) =>
    [
      "active",
      "trialing",
      "past_due",
      "unpaid",
      "incomplete",
      "paused",
    ].includes(subscription.status),
  );
  const currentSubscription =
    proSubscription ?? subscriptionNeedingManagement ?? subscriptions?.[0];
  const periodEnd = currentSubscription?.current_period_end
    ? new Date(currentSubscription.current_period_end).toLocaleDateString(
        undefined,
        { dateStyle: "medium" },
      )
    : null;
  const checkout = (await searchParams).checkout;
  const checkoutConfigured =
    process.env.PAYWALL_ENABLED?.toLowerCase() === "true" &&
    !!configuredPriceId?.startsWith("price_");
  const canCheckout = checkoutConfigured && !subscriptionNeedingManagement;

  return (
    <BillingManager
      checkoutConfigured={checkoutConfigured}
      canCheckout={canCheckout}
      customerExists={!!customer}
      status={currentSubscription?.status ?? null}
      cancelAtPeriodEnd={currentSubscription?.cancel_at_period_end ?? false}
      periodEnd={periodEnd}
      checkoutResult={
        checkout === "success" || checkout === "cancelled" ? checkout : null
      }
    />
  );
}

export default function BillingPage(props: Props) {
  return (
    <main className="flex flex-1 flex-col items-center px-4 py-10 sm:px-6">
      <div className="w-full max-w-3xl">
        <Link
          href="/"
          className="text-primary mb-6 inline-flex h-8 items-center text-sm hover:underline"
        >
          ← Back to Crystal
        </Link>
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">
            Billing settings
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Manage your Crystal subscription. Model usage remains billed by your
            AI provider through your own API key.
          </p>
        </div>
        <Suspense
          fallback={
            <p className="text-muted-foreground text-sm" aria-live="polite">
              Loading billing settings…
            </p>
          }
        >
          <BillingSettings {...props} />
        </Suspense>
      </div>
    </main>
  );
}
