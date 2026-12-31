import {
  UPTIME_ALERT_DELIVERY_RETENTION_DAYS,
  UPTIME_CLOSED_INCIDENT_RETENTION_DAYS,
  UPTIME_DAILY_RETENTION_DAYS,
  UPTIME_RAW_RETENTION_DAYS,
  UPTIME_RETENTION_BATCH_SIZE,
} from "@agency-saas/contracts";
import { sql } from "drizzle-orm";
import type { Logger } from "pino";
import { getDatabase } from "./database.js";

async function deleteInBatches(
  statement: ReturnType<typeof sql>,
  batchSize = UPTIME_RETENTION_BATCH_SIZE,
): Promise<number> {
  const { db } = getDatabase();
  let deleted = 0;
  while (true) {
    const result = await db.execute(statement);
    const count = Number(
      typeof result === "object" &&
        result !== null &&
        "count" in result &&
        typeof result.count === "number"
        ? result.count
        : typeof result === "object" &&
            result !== null &&
            "rowCount" in result &&
            typeof result.rowCount === "number"
          ? result.rowCount
          : Array.isArray(result)
            ? result.length
            : 0,
    );
    deleted += count;
    if (count < batchSize) break;
  }
  return deleted;
}

export async function purgeExpiredUptimeHistory(
  now = new Date(),
  batchSize = UPTIME_RETENTION_BATCH_SIZE,
): Promise<{
  rawDeleted: number;
  dailyDeleted: number;
  deliveriesDeleted: number;
  incidentsDeleted: number;
}> {
  const rawBefore = new Date(
    now.getTime() - UPTIME_RAW_RETENTION_DAYS * 86_400_000,
  );
  const dailyBefore = new Date(
    now.getTime() - UPTIME_DAILY_RETENTION_DAYS * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  const deliveriesBefore = new Date(
    now.getTime() - UPTIME_ALERT_DELIVERY_RETENTION_DAYS * 86_400_000,
  );
  const incidentsBefore = new Date(
    now.getTime() - UPTIME_CLOSED_INCIDENT_RETENTION_DAYS * 86_400_000,
  );

  const rawDeleted = await deleteInBatches(
    sql`delete from uptime_checks where id in (
      select id from uptime_checks where checked_at < ${rawBefore.toISOString()}::timestamptz limit ${batchSize}
    )`,
    batchSize,
  );
  const dailyDeleted = await deleteInBatches(
    sql`delete from uptime_daily_stats where id in (
      select id from uptime_daily_stats where day < ${dailyBefore}::date limit ${batchSize}
    )`,
    batchSize,
  );
  const deliveriesDeleted = await deleteInBatches(
    sql`delete from alert_deliveries where id in (
      select id from alert_deliveries
      where (
          status in ('sent', 'failed')
          and created_at < ${deliveriesBefore.toISOString()}::timestamptz
          and not (
            event_kind = 'incident-open'
            and site_id in (
              select site_id from uptime_incidents where status = 'open'
            )
          )
        )
        or (
          status = 'pending'
          and channel_id in (
            select id from notification_channels where enabled = false
          )
        )
      limit ${batchSize}
    )`,
    batchSize,
  );
  const incidentsDeleted = await deleteInBatches(
    sql`delete from uptime_incidents where id in (
      select id from uptime_incidents
      where status = 'closed'
        and closed_at is not null
        and closed_at < ${incidentsBefore.toISOString()}::timestamptz
      limit ${batchSize}
    )`,
    batchSize,
  );

  return { rawDeleted, dailyDeleted, deliveriesDeleted, incidentsDeleted };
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
      if (
        result.rawDeleted +
          result.dailyDeleted +
          result.deliveriesDeleted +
          result.incidentsDeleted >
        0
      ) {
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
