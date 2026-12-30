import { plansEnabled, deepWorkerConfigured } from "@agency-saas/db";

// A test customer must never grant access to a production workspace.
export function billingConfig() {
  if (!plansEnabled()) return null;
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  const webhook = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const price = process.env.STRIPE_PRO_PRICE_ID?.trim();
  if (!secret || !webhook?.startsWith("whsec_") || !price?.startsWith("price_"))
    return null;
  const live = process.env.WEBPROBE_STRIPE_LIVE === "1";
  if (!secret.startsWith(live ? "sk_live_" : "sk_test_")) return null;
  try {
    const url = new URL(process.env.BETTER_AUTH_URL ?? "");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    if (
      live
        ? local || url.protocol !== "https:"
        : !local || !["http:", "https:"].includes(url.protocol)
    )
      return null;
    return {
      secret,
      webhook,
      price,
      live,
      returnUrl: url.origin + "/abonnement",
    };
  } catch {
    return null;
  }
}
export type BillingConfig = NonNullable<ReturnType<typeof billingConfig>>;

// Subscription management stays available when new sales are paused.
export function acceptsSubscriptions(config: BillingConfig | null) {
  return (
    !!config &&
    (!config.live ||
      (process.env.WEBPROBE_RUNTIME_ENV === "production" &&
        deepWorkerConfigured()))
  );
}
