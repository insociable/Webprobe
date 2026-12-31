import {
  UPTIME_DEFAULT_INTERVAL_MINUTES,
  UptimeJobSchema,
  type UptimeJob,
} from "@agency-saas/contracts";
import { sites, uptimeMonitors } from "@agency-saas/db";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import { and, asc, eq, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { uptimeChecks } from "@agency-saas/db";
import type { Logger } from "pino";
import { getDatabase } from "./database.js";
import { nextUptimeCheckAt, staggeredFirstCheckAt } from "./uptime-incident.js";

export async function ensureUptimeMonitors(
  now = new Date(),
  batchSize = 100,
): Promise<number> {
  const { db } = getDatabase();
  const verifiedSites = await db
    .select({
      id: sites.id,
      organizationId: sites.organizationId,
      site: sites,
    })
    .from(sites)
    .leftJoin(uptimeMonitors, eq(uptimeMonitors.siteId, sites.id))
    .where(and(eq(sites.status, "active"), isNull(uptimeMonitors.id)))
    .limit(batchSize);

  let created = 0;
  for (const row of verifiedSites) {
    if (!hasCurrentSiteOwnershipProof(row.site, now)) continue;
    const inserted = await db
      .insert(uptimeMonitors)
      .values({
        organizationId: row.organizationId,
        siteId: row.id,
        enabled: true,
        intervalMinutes: UPTIME_DEFAULT_INTERVAL_MINUTES,
        nextCheckAt: staggeredFirstCheckAt(
          row.id,
          now,
          UPTIME_DEFAULT_INTERVAL_MINUTES,
        ),
      })
      .onConflictDoNothing()
      .returning({ id: uptimeMonitors.id });
    created += inserted.length;
  }
  return created;
}

export async function initializeMissingUptimeCursors(
  now = new Date(),
  batchSize = 100,
): Promise<number> {
  const { db } = getDatabase();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: uptimeMonitors.id,
        siteId: uptimeMonitors.siteId,
        intervalMinutes: uptimeMonitors.intervalMinutes,
      })
      .from(uptimeMonitors)
      .where(
        and(
          eq(uptimeMonitors.enabled, true),
          isNull(uptimeMonitors.nextCheckAt),
        ),
      )
      .limit(batchSize)
      .for("update", { of: uptimeMonitors, skipLocked: true });

    for (const row of rows) {
      await tx
        .update(uptimeMonitors)
        .set({
          nextCheckAt: staggeredFirstCheckAt(
            row.siteId,
            now,
            row.intervalMinutes,
          ),
          updatedAt: now,
        })
        .where(
          and(
            eq(uptimeMonitors.id, row.id),
            isNull(uptimeMonitors.nextCheckAt),
          ),
        );
    }
    return rows.length;
  });
}

export async function claimDueUptimeMonitors(
  now = new Date(),
  batchSize = 25,
): Promise<UptimeJob[]> {
  const { db } = getDatabase();
  return db.transaction(async (tx) => {
    const due = await tx
      .select({
        monitor: uptimeMonitors,
        site: sites,
      })
      .from(uptimeMonitors)
      .innerJoin(
        sites,
        and(
          eq(uptimeMonitors.siteId, sites.id),
          eq(uptimeMonitors.organizationId, sites.organizationId),
        ),
      )
      .where(
        and(
          eq(uptimeMonitors.enabled, true),
          isNotNull(uptimeMonitors.nextCheckAt),
          lte(uptimeMonitors.nextCheckAt, now),
        ),
      )
      .orderBy(asc(uptimeMonitors.nextCheckAt))
      .limit(batchSize)
      .for("update", { of: uptimeMonitors, skipLocked: true });

    const jobs: UptimeJob[] = [];
    for (const row of due) {
      const scheduledFor = row.monitor.nextCheckAt ?? now;
      await tx
        .update(uptimeMonitors)
        .set({
          nextCheckAt: nextUptimeCheckAt(now, row.monitor.intervalMinutes),
          lastClaimedAt: now,
          lastScheduledFor: scheduledFor,
          updatedAt: now,
        })
        .where(eq(uptimeMonitors.id, row.monitor.id));

      if (!hasCurrentSiteOwnershipProof(row.site, now)) {
        continue;
      }

      jobs.push(
        UptimeJobSchema.parse({
          monitorId: row.monitor.id,
          organizationId: row.monitor.organizationId,
          siteId: row.monitor.siteId,
          scheduledFor: scheduledFor.toISOString(),
        }),
      );
    }
    return jobs;
  });
}

export async function recoverUnprocessedUptimeClaims(
  now = new Date(),
  staleAfterMs = 60_000,
  batchSize = 25,
): Promise<UptimeJob[]> {
  const { db } = getDatabase();
  const staleBefore = new Date(now.getTime() - staleAfterMs);
  const rows = await db
    .select({
      monitor: uptimeMonitors,
      site: sites,
    })
    .from(uptimeMonitors)
    .innerJoin(
      sites,
      and(
        eq(uptimeMonitors.siteId, sites.id),
        eq(uptimeMonitors.organizationId, sites.organizationId),
      ),
    )
    .where(
      and(
        eq(uptimeMonitors.enabled, true),
        isNotNull(uptimeMonitors.lastScheduledFor),
        isNotNull(uptimeMonitors.lastClaimedAt),
        lte(uptimeMonitors.lastClaimedAt, staleBefore),
        or(
          isNull(uptimeMonitors.lastCheckAt),
          lt(uptimeMonitors.lastCheckAt, uptimeMonitors.lastScheduledFor),
        ),
      ),
    )
    .limit(batchSize);

  const jobs: UptimeJob[] = [];
  for (const row of rows) {
    if (!row.monitor.lastScheduledFor) continue;
    if (!hasCurrentSiteOwnershipProof(row.site, now)) continue;
    const existing = await db
      .select({ id: uptimeChecks.id })
      .from(uptimeChecks)
      .where(
        and(
          eq(uptimeChecks.monitorId, row.monitor.id),
          eq(uptimeChecks.scheduledFor, row.monitor.lastScheduledFor),
        ),
      )
      .limit(1);
    if (existing.length > 0) continue;
    jobs.push(
      UptimeJobSchema.parse({
        monitorId: row.monitor.id,
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        scheduledFor: row.monitor.lastScheduledFor.toISOString(),
      }),
    );
  }
  return jobs;
}

export async function runUptimeSchedulerTick(
  enqueue: (job: UptimeJob) => Promise<void>,
  hasJob: (jobId: string) => Promise<boolean>,
  now = new Date(),
) {
  const created = await ensureUptimeMonitors(now);
  const initialized = await initializeMissingUptimeCursors(now);
  const recovered = await recoverUnprocessedUptimeClaims(now);
  const claimed = await claimDueUptimeMonitors(now);
  let enqueued = 0;
  for (const job of [...recovered, ...claimed]) {
    const jobId = uptimeJobId(job);
    if (await hasJob(jobId)) continue;
    await enqueue(job);
    enqueued += 1;
  }
  return {
    created,
    initialized,
    recovered: recovered.length,
    claimed: claimed.length,
    enqueued,
  };
}

export function uptimeJobId(job: UptimeJob): string {
  return `uptime-${job.monitorId}-${job.scheduledFor.replace(/[:.]/g, "")}`;
}

export function startUptimeSchedulerCoordinator(options: {
  logger: Logger;
  enqueue: (job: UptimeJob) => Promise<void>;
  hasJob: (jobId: string) => Promise<boolean>;
  intervalMs?: number;
}) {
  const intervalMs = options.intervalMs ?? 15_000;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current = Promise.resolve();

  const execute = async () => {
    try {
      const result = await runUptimeSchedulerTick(
        options.enqueue,
        options.hasJob,
      );
      if (
        result.created +
          result.initialized +
          result.recovered +
          result.claimed +
          result.enqueued >
        0
      ) {
        options.logger.info(result, "uptime scheduler tick");
      }
    } catch (error) {
      options.logger.error(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "uptime scheduler tick failed",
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

export async function disableUptimeMonitorForSite(
  siteId: string,
): Promise<void> {
  const { db } = getDatabase();
  await db
    .update(uptimeMonitors)
    .set({
      enabled: false,
      currentStatus: "paused",
      nextCheckAt: null,
      updatedAt: sql`now()`,
    })
    .where(eq(uptimeMonitors.siteId, siteId));
}
