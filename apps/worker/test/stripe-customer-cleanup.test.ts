import { describe, expect, it } from "vitest";
import {
  stripeCleanupConfigured,
  stripeCleanupRetryDelayMs,
} from "../src/stripe-customer-cleanup.js";

describe("stripe customer cleanup policy", () => {
  it("does nothing unless a matching Stripe secret is configured", () => {
    expect(stripeCleanupConfigured({})).toBe(false);
    expect(
      stripeCleanupConfigured({
        STRIPE_SECRET_KEY: "sk_live_example",
        WEBPROBE_STRIPE_LIVE: "0",
      }),
    ).toBe(false);
    expect(
      stripeCleanupConfigured({
        STRIPE_SECRET_KEY: "sk_test_example",
        WEBPROBE_STRIPE_LIVE: "0",
      }),
    ).toBe(true);
  });

  it("backs off retries instead of hammering Stripe every minute", () => {
    expect(stripeCleanupRetryDelayMs(1)).toBe(60_000);
    expect(stripeCleanupRetryDelayMs(2)).toBe(120_000);
    expect(stripeCleanupRetryDelayMs(8)).toBe(60 * 60_000);
  });
});
