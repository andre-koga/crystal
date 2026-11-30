import "server-only";
import Stripe from "stripe";

export class StripeConfigurationError extends Error {
  constructor() {
    super("Stripe is not configured for this environment.");
    this.name = "StripeConfigurationError";
  }
}

export function getStripeClient() {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (
    !secretKey ||
    (!secretKey.startsWith("sk_test_") && !secretKey.startsWith("rk_test_"))
  ) {
    throw new StripeConfigurationError();
  }

  return new Stripe(secretKey);
}
