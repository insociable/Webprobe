import {
  UPTIME_DEFAULT_INTERVAL_MINUTES,
  UptimeJobSchema,
  type UptimeJob,
} from "@agency-saas/contracts";
import {
  clampUptimeIntervalMinutes,
  planFor,
  siteIncluded,
  sites,
  uptimeChecks,
  uptimeMonitors,
} from "@agency-saas/db";
import { resolveUptimeMinIntervalMinutes } from "@agency-saas/contracts";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import type { Logger } from "pino";
import { getDatabase } from "./database.js";
import {
  nominalNextUptimeCheckAt,
  staggeredFirstCheckAt,
} from "./uptime-incident.js";

export function resolveUptimeSchedulerBatchSize(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.WEBPROBE_UPTIME_CLAIM_BATCH?.trim();
  if (!raw) return 100;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return 100;
  return Math.min(500, value);
}

export function resolveUptimeSchedulerIntervalMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.WEBPROBE_UPTIME_SCHEDULER_INTERVAL_MS?.trim();
  if (!raw) return 10_000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1_000) return 10_000;
  return Math.min(60_000, value);
}

const CHECK_LEASE_MS = 120_000;

export async function ensureUptimeMonitors(
  now = new Date(),
  batchSize = 100,
): Promise<number> {
  const { db } = getDatabase();
  let created = 0;
  const pageSize = Math.max(batchSize, 50);

  while (created < batchSize) {
    const verifiedSites = await db
      .select({
        id: sites.id,
        organizationId: sites.organizationId,
        site: sites,
      })
      .from(sites)
      .leftJoin(uptimeMonitors, eq(uptimeMonitors.siteId, sites.id))
      .where(
        and(
          eq(sites.status, "active"),
          isNotNull(sites.verifiedAt),
          isNotNull(sites.ownershipTokenHash),
          isNull(sites.ownershipInvalidatedAt),
          isNotNull(sites.ownershipExpiresAt),
          gt(sites.ownershipExpiresAt, now),
          isNull(uptimeMonitors.id),
        ),
      )
      .orderBy(asc(sites.createdAt), asc(sites.id))
      .limit(pageSize);

    if (verifiedSites.length === 0) break;

    let progressed = 0;
    for (const row of verifiedSites) {
      if (created >= batchSize) break;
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
      progressed += inserted.length;
    }

    if (progressed === 0 || verifiedSites.length < pageSize) break;
  }
  return created;
}

export async function clampUptimeMonitorsToPlans(
  now = new Date(),
): Promise<number> {
  const { db } = getDatabase();
  const monitors = await db
    .select({
      id: uptimeMonitors.id,
      organizationId: uptimeMonitors.organizationId,
      siteId: uptimeMonitors.siteId,
      intervalMinutes: uptimeMonitors.intervalMinutes,
      extraUrls: uptimeMonitors.extraUrls,
      enabled: uptimeMonitors.enabled,
    })
    .from(uptimeMonitors);
  const floor = resolveUptimeMinIntervalMinutes(process.env);
  let clamped = 0;
  const planCache = new Map<string, Awaited<ReturnType<typeof planFor>>>();
  for (const monitor of monitors) {
    let plan = planCache.get(monitor.organizationId);
    if (!plan) {
      plan = await planFor(db, monitor.organizationId, now);
      planCache.set(monitor.organizationId, plan);
    }
    const interval = clampUptimeIntervalMinutes(
      monitor.intervalMinutes,
      plan,
      floor,
    );
    const included = await siteIncluded(
      db,
      monitor.organizationId,
      monitor.siteId,
      plan,
    );
    if (
      interval !== monitor.intervalMinutes ||
      (!included && monitor.enabled)
    ) {
      await db
        .update(uptimeMonitors)
        .set({
          intervalMinutes: interval,
          ...(included
            ? {}
            : {
                enabled: false,
                currentStatus: "paused",
                nextCheckAt: null,
              }),
          updatedAt: now,
        })
        .where(eq(uptimeMonitors.id, monitor.id));
      clamped += 1;
    }
  }
  return clamped;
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

function previousRunStillOpen(
  monitor: typeof uptimeMonitors.$inferSelect,
  now: Date,
) {
  if (!monitor.lastClaimedAt || !monitor.lastScheduledFor) return false;
  const completed =
    monitor.lastCheckAt !== null &&
    monitor.lastCheckAt.getTime() >= monitor.lastScheduledFor.getTime();
  if (completed) return false;
  return now.getTime() - monitor.lastClaimedAt.getTime() < CHECK_LEASE_MS;
}

export async function claimDueUptimeMonitors(
  now = new Date(),
  batchSize = resolveUptimeSchedulerBatchSize(),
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
      if (previousRunStillOpen(row.monitor, now)) {
        continue;
      }
      const scheduledFor = row.monitor.nextCheckAt ?? now;
      const plan = await planFor(tx, row.monitor.organizationId, now);
      await tx
        .update(uptimeMonitors)
        .set({
          nextCheckAt: nominalNextUptimeCheckAt(
            scheduledFor,
            row.monitor.intervalMinutes,
            now,
          ),
          lastClaimedAt: now,
          lastScheduledFor: scheduledFor,
          updatedAt: now,
        })
        .where(eq(uptimeMonitors.id, row.monitor.id));

      if (!hasCurrentSiteOwnershipProof(row.site, now)) {
        continue;
      }
      if (
        !(await siteIncluded(
          tx,
          row.monitor.organizationId,
          row.monitor.siteId,
          plan,
        ))
      ) {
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
  batchSize = resolveUptimeSchedulerBatchSize(),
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
  const batchSize = resolveUptimeSchedulerBatchSize();
  const created = await ensureUptimeMonitors(now, batchSize);
  const clamped = await clampUptimeMonitorsToPlans(now);
  const initialized = await initializeMissingUptimeCursors(now, batchSize);
  const recovered = await recoverUnprocessedUptimeClaims(
    now,
    60_000,
    batchSize,
  );
  const claimed = await claimDueUptimeMonitors(now, batchSize);
  let enqueued = 0;
  for (const job of [...recovered, ...claimed]) {
    const jobId = uptimeJobId(job);
    if (await hasJob(jobId)) continue;
    await enqueue(job);
    enqueued += 1;
  }
  return {
    created,
    clamped,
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
  const intervalMs = options.intervalMs ?? resolveUptimeSchedulerIntervalMs();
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
