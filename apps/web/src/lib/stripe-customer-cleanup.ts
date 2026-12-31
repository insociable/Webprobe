import { stripeCustomerCleanupTasks } from "@agency-saas/db";
import { eq, sql } from "drizzle-orm";
import { billingConfig } from "./billing-config";
import { stripeClient } from "./billing";
import { db } from "./database";

export async function cancelStripeCustomerSubscriptions(
  customerId: string,
): Promise<void> {
  const config = billingConfig();
  if (!config) {
    throw new Error("stripe-unconfigured");
  }
  const stripe = stripeClient(config);
  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 20,
  });
  for (const subscription of subscriptions.data) {
    if (subscription.status !== "canceled") {
      await stripe.subscriptions.cancel(subscription.id);
    }
  }
}

export function stripeCleanupRetryDelayMs(attempts: number): number {
  return Math.min(
    60 * 60_000,
    60_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 6),
  );
}

export async function processStripeCustomerCleanup(
  customerId: string,
): Promise<boolean> {
  if (!billingConfig()) {
    return false;
  }

  try {
    await cancelStripeCustomerSubscriptions(customerId);
    await db
      .delete(stripeCustomerCleanupTasks)
      .where(eq(stripeCustomerCleanupTasks.customerId, customerId));
    return true;
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : error instanceof Error
          ? error.message.slice(0, 120)
          : "stripe-cleanup-failed";
    if (code === "resource_missing") {
      await db
        .delete(stripeCustomerCleanupTasks)
        .where(eq(stripeCustomerCleanupTasks.customerId, customerId));
      return true;
    }
    const [task] = await db
      .select({ attempts: stripeCustomerCleanupTasks.attempts })
      .from(stripeCustomerCleanupTasks)
      .where(eq(stripeCustomerCleanupTasks.customerId, customerId))
      .limit(1);
    const attempts = (task?.attempts ?? 0) + 1;
    await db
      .update(stripeCustomerCleanupTasks)
      .set({
        attempts: sql`${stripeCustomerCleanupTasks.attempts} + 1`,
        lastErrorCode: code.slice(0, 120),
        nextAttemptAt: new Date(
          Date.now() + stripeCleanupRetryDelayMs(attempts),
        ),
      })
      .where(eq(stripeCustomerCleanupTasks.customerId, customerId));
    console.error("Stripe customer cleanup failed");
    return false;
  }
}
