"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type BillingManagerProps = {
  checkoutConfigured: boolean;
  canCheckout: boolean;
  customerExists: boolean;
  status: string | null;
  cancelAtPeriodEnd: boolean;
  periodEnd: string | null;
  checkoutResult: "success" | "cancelled" | null;
};

function displayStatus(status: string | null) {
  if (!status) return "No subscription";
  if (status === "past_due" || status === "unpaid") return "Payment issue";
  return status.replaceAll("_", " ");
}

export function BillingManager({
  checkoutConfigured,
  canCheckout,
  customerExists,
  status,
  cancelAtPeriodEnd,
  periodEnd,
  checkoutResult,
}: BillingManagerProps) {
  const [pending, setPending] = useState<"checkout" | "portal" | null>(null);

  async function openStripeSession(kind: "checkout" | "portal") {
    setPending(kind);
    try {
      const response = await fetch(`/api/stripe/${kind}`, { method: "POST" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : "Could not open Stripe. Please try again.";
        throw new Error(message);
      }
      if (
        typeof body !== "object" ||
        body === null ||
        !("url" in body) ||
        typeof body.url !== "string"
      ) {
        throw new Error("Stripe did not return a billing link.");
      }
      window.location.assign(body.url);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not open Stripe.",
      );
      setPending(null);
    }
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Your Crystal plan</CardTitle>
          <p className="text-muted-foreground text-sm">
            Stripe checkout is restricted to test mode until live billing is
            separately approved and configured.
          </p>
        </CardHeader>
        <CardContent className="grid gap-4">
          {checkoutResult === "success" && (
            <p className="rounded-lg border p-3 text-sm" role="status">
              Checkout returned successfully. Your subscription access updates
              after Stripe confirms it by webhook; refresh in a moment.
            </p>
          )}
          {checkoutResult === "cancelled" && (
            <p
              className="text-muted-foreground rounded-lg border p-3 text-sm"
              role="status"
            >
              Checkout was cancelled. No subscription was started.
            </p>
          )}

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Subscription status</dt>
              <dd className="mt-1 font-medium capitalize">
                {displayStatus(status)}
              </dd>
            </div>
            {periodEnd && (
              <div>
                <dt className="text-muted-foreground">
                  {cancelAtPeriodEnd ? "Access ends" : "Current period ends"}
                </dt>
                <dd className="mt-1 font-medium">{periodEnd}</dd>
              </div>
            )}
          </dl>

          {status && cancelAtPeriodEnd && periodEnd && (
            <p className="text-muted-foreground text-sm">
              Cancellation is scheduled for {periodEnd}. Your access remains
              available until then.
            </p>
          )}

          {!checkoutConfigured && (
            <p className="text-muted-foreground text-sm">
              Checkout is not available yet. Plan pricing and free-plan limits
              have not been finalized.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {canCheckout && (
              <Button
                disabled={pending !== null}
                onClick={() => openStripeSession("checkout")}
              >
                {pending === "checkout" ? "Opening checkout…" : "Subscribe"}
              </Button>
            )}
            {customerExists && (
              <Button
                variant="outline"
                disabled={pending !== null}
                onClick={() => openStripeSession("portal")}
              >
                {pending === "portal" ? "Opening billing…" : "Manage billing"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <p className="text-muted-foreground text-xs">
        Crystal does not charge for AI model tokens. Your provider bills API
        usage directly to the account associated with your saved key.
      </p>
    </div>
  );
}
