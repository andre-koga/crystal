import { afterEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { getStripeClient, StripeConfigurationError } from "./stripe-client";

describe("test-mode Stripe client", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("requires an API key", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");

    expect(() => getStripeClient()).toThrow(StripeConfigurationError);
  });

  it("rejects live-mode keys unconditionally", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_do_not_use");

    expect(() => getStripeClient()).toThrow(StripeConfigurationError);
  });

  it("accepts test-mode secret and restricted keys", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_crystal");
    expect(getStripeClient()).toBeInstanceOf(Stripe);

    vi.stubEnv("STRIPE_SECRET_KEY", "rk_test_crystal");
    expect(getStripeClient()).toBeInstanceOf(Stripe);
  });
});
