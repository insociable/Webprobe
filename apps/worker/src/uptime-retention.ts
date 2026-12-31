import {
  UPTIME_DAILY_RETENTION_DAYS,
  UPTIME_RAW_RETENTION_DAYS,
} from "@agency-saas/contracts";
import { uptimeChecks, uptimeDailyStats } from "@agency-saas/db";
import { lt } from "drizzle-orm";
import type { Logger } from "pino";
import { getDatabase } from "./database.js";

export async function purgeExpiredUptimeHistory(
  now = new Date(),
): Promise<{ rawDeleted: number; dailyDeleted: number }> {
  const { db } = getDatabase();
  const rawBefore = new Date(
    now.getTime() - UPTIME_RAW_RETENTION_DAYS * 86_400_000,
  );
  const dailyBefore = new Date(
    now.getTime() - UPTIME_DAILY_RETENTION_DAYS * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);

  const rawDeleted = await db
    .delete(uptimeChecks)
    .where(lt(uptimeChecks.checkedAt, rawBefore))
    .returning({ id: uptimeChecks.id });
  const dailyDeleted = await db
    .delete(uptimeDailyStats)
    .where(lt(uptimeDailyStats.day, dailyBefore))
    .returning({ id: uptimeDailyStats.id });

  return {
    rawDeleted: rawDeleted.length,
    dailyDeleted: dailyDeleted.length,
  };
}

export function startUptimeRetentionCoordinator(options: {
  logger: Logger;
  intervalMs?: number;
}) {
  const intervalMs = options.intervalMs ?? 6 * 60 * 60_000;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current = Promise.resolve();

  const execute = async () => {
    try {
      const result = await purgeExpiredUptimeHistory();
      if (result.rawDeleted + result.dailyDeleted > 0) {
        options.logger.info(result, "uptime retention tick");
      }
    } catch (error) {
      options.logger.error(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "uptime retention tick failed",
      );
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          current = execute();
        }, intervalMs);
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
