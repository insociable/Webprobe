import { stripeCustomerCleanupTasks } from "@agency-saas/db";
import { asc, eq, lte, sql } from "drizzle-orm";
import type { Logger } from "pino";
import Stripe from "stripe";
import { getDatabase } from "./database.js";

const INTERVAL_MS = 60_000;
const BATCH_SIZE = 20;
const MAX_RETRY_DELAY_MS = 60 * 60_000;

export function stripeCleanupRetryDelayMs(attempts: number): number {
  return Math.min(
    MAX_RETRY_DELAY_MS,
    60_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 6),
  );
}

export function stripeCleanupConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return stripeSecret(env) !== null;
}

function stripeSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) return null;
  const live = env.WEBPROBE_STRIPE_LIVE === "1";
  if (!secret.startsWith(live ? "sk_live_" : "sk_test_")) return null;
  return secret;
}

async function cancelSubscriptions(customerId: string): Promise<void> {
  const secret = stripeSecret();
  if (!secret) {
    throw new Error("stripe-unconfigured");
  }
  const stripe = new Stripe(secret, { timeout: 5000, maxNetworkRetries: 0 });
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

export async function purgePendingStripeCustomers(
  now = new Date(),
): Promise<{ checked: number; completed: number; retried: number }> {
  const result = { checked: 0, completed: 0, retried: 0 };
  if (!stripeCleanupConfigured()) {
    return result;
  }

  const { db } = getDatabase();
  const tasks = await db
    .select()
    .from(stripeCustomerCleanupTasks)
    .where(lte(stripeCustomerCleanupTasks.nextAttemptAt, now))
    .orderBy(
      asc(stripeCustomerCleanupTasks.nextAttemptAt),
      asc(stripeCustomerCleanupTasks.id),
    )
    .limit(BATCH_SIZE);

  result.checked = tasks.length;
  for (const task of tasks) {
    try {
      await cancelSubscriptions(task.customerId);
      await db
        .delete(stripeCustomerCleanupTasks)
        .where(eq(stripeCustomerCleanupTasks.id, task.id));
      result.completed += 1;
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
          .where(eq(stripeCustomerCleanupTasks.id, task.id));
        result.completed += 1;
        continue;
      }
      const attempts = task.attempts + 1;
      await db
        .update(stripeCustomerCleanupTasks)
        .set({
          attempts: sql`${stripeCustomerCleanupTasks.attempts} + 1`,
          lastErrorCode: code.slice(0, 120),
          nextAttemptAt: new Date(
            now.getTime() + stripeCleanupRetryDelayMs(attempts),
          ),
        })
        .where(eq(stripeCustomerCleanupTasks.id, task.id));
      result.retried += 1;
    }
  }
  return result;
}

export function startStripeCustomerCleanupCoordinator(options: {
  logger: Logger;
}) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current = Promise.resolve();

  const execute = async () => {
    try {
      const result = await purgePendingStripeCustomers();
      if (result.retried > 0) {
        options.logger.warn(result, "stripe customer cleanup requires retry");
      } else if (result.checked > 0) {
        options.logger.info(result, "stripe customer cleanup tick");
      }
    } catch (error) {
      options.logger.error(
        { errorName: error instanceof Error ? error.name : "UnknownError" },
        "stripe customer cleanup tick failed",
      );
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          current = execute();
        }, INTERVAL_MS);
      }
    }
  };
  current = execute();

  return {
    async stop(): Promise<void> {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    },
  };
}
