import { UPTIME_TLS_ALERT_DAYS, type UptimeJob } from "@agency-saas/contracts";
import {
  planFor,
  siteIncluded,
  sites,
  uptimeChecks,
  uptimeDailyStats,
  uptimeIncidents,
  uptimeMonitors,
  uptimePlanLimits,
  alertDeliveries,
} from "@agency-saas/db";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import { and, eq, sql } from "drizzle-orm";
import { getDatabase } from "./database.js";
import { enqueueAlertDeliveries } from "./uptime-alerts.js";
import { extraUrlAllowed, runUptimeHttpCheck } from "./uptime-check.js";
import {
  applyUptimeCheckResult,
  isAlertSuppressed,
  shouldSendTlsExpiryAlert,
  utcDay,
} from "./uptime-incident.js";

function monitorUrls(canonicalUrl: string, extraUrls: string[]): string[] {
  const urls = [canonicalUrl];
  for (const extra of extraUrls.slice(0, 3)) {
    if (extraUrlAllowed(canonicalUrl, extra) && !urls.includes(extra)) {
      urls.push(extra);
    }
  }
  return urls;
}

async function persistCheck(input: {
  organizationId: string;
  siteId: string;
  monitorId: string;
  url: string;
  scheduledFor: Date;
  isRecheck: boolean;
  result: Awaited<ReturnType<typeof runUptimeHttpCheck>>;
  now: Date;
}): Promise<boolean> {
  const { db } = getDatabase();
  const inserted = await db
    .insert(uptimeChecks)
    .values({
      organizationId: input.organizationId,
      siteId: input.siteId,
      monitorId: input.monitorId,
      url: input.url,
      scheduledFor: input.scheduledFor,
      isRecheck: input.isRecheck,
      ok: input.result.ok,
      statusCode: input.result.statusCode,
      durationMs: input.result.durationMs,
      tlsDaysRemaining: input.result.tlsDaysRemaining,
      finalUrl: input.result.finalUrl,
      errorKind: input.result.ok ? null : input.result.errorKind,
      errorCode: input.result.ok ? null : input.result.errorCode,
      checkedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: uptimeChecks.id });
  return inserted.length === 1;
}

async function bumpDailyStats(input: {
  organizationId: string;
  siteId: string;
  ok: boolean;
  durationMs: number | null;
  now: Date;
}): Promise<void> {
  const { db } = getDatabase();
  const day = utcDay(input.now);
  await db
    .insert(uptimeDailyStats)
    .values({
      organizationId: input.organizationId,
      siteId: input.siteId,
      day,
      checksTotal: 1,
      checksSuccess: input.ok ? 1 : 0,
      durationMsSum: input.durationMs ?? 0,
      durationSamples: input.durationMs === null ? 0 : 1,
    })
    .onConflictDoUpdate({
      target: [uptimeDailyStats.siteId, uptimeDailyStats.day],
      set: {
        checksTotal: sql`${uptimeDailyStats.checksTotal} + 1`,
        checksSuccess: sql`${uptimeDailyStats.checksSuccess} + ${input.ok ? 1 : 0}`,
        durationMsSum: sql`${uptimeDailyStats.durationMsSum} + ${input.durationMs ?? 0}`,
        durationSamples: sql`${uptimeDailyStats.durationSamples} + ${input.durationMs === null ? 0 : 1}`,
      },
    });
}

export async function processUptimeJob(
  job: UptimeJob,
  now = new Date(),
  deps: {
    check?: typeof runUptimeHttpCheck;
  } = {},
): Promise<{ skipped: boolean; ok: boolean | null }> {
  const check = deps.check ?? runUptimeHttpCheck;
  const { db } = getDatabase();
  const scheduledFor = new Date(job.scheduledFor);

  const [row] = await db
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
        eq(uptimeMonitors.id, job.monitorId),
        eq(uptimeMonitors.organizationId, job.organizationId),
        eq(uptimeMonitors.siteId, job.siteId),
      ),
    )
    .limit(1);

  if (!row || !row.monitor.enabled) {
    return { skipped: true, ok: null };
  }
  if (!hasCurrentSiteOwnershipProof(row.site, now)) {
    return { skipped: true, ok: null };
  }
  const planForSite = await planFor(db, row.monitor.organizationId, now);
  if (
    !(await siteIncluded(
      db,
      row.monitor.organizationId,
      row.monitor.siteId,
      planForSite,
    ))
  ) {
    return { skipped: true, ok: null };
  }

  const existing = await db
    .select({ id: uptimeChecks.id })
    .from(uptimeChecks)
    .where(
      and(
        eq(uptimeChecks.monitorId, row.monitor.id),
        eq(uptimeChecks.scheduledFor, scheduledFor),
        eq(uptimeChecks.isRecheck, false),
      ),
    )
    .limit(1);
  if (existing.length > 0 && !row.monitor.awaitingRecheck) {
    return { skipped: true, ok: null };
  }

  const plan = planForSite;
  const extraUrls = row.monitor.extraUrls.slice(
    0,
    uptimePlanLimits(plan).maxExtraUrls,
  );
  const urls = monitorUrls(row.site.canonicalUrl, extraUrls);
  const results = [];
  for (const url of urls) {
    results.push(await check(url));
  }
  const aggregateOk = results.every((result) => result.ok);
  const primary = results[0]!;

  const wrote = await persistCheck({
    organizationId: row.monitor.organizationId,
    siteId: row.monitor.siteId,
    monitorId: row.monitor.id,
    url: row.site.canonicalUrl,
    scheduledFor,
    isRecheck: false,
    result: primary,
    now,
  });
  if (!wrote && !row.monitor.awaitingRecheck) {
    return { skipped: true, ok: aggregateOk };
  }

  for (let index = 1; index < urls.length; index += 1) {
    await persistCheck({
      organizationId: row.monitor.organizationId,
      siteId: row.monitor.siteId,
      monitorId: row.monitor.id,
      url: urls[index]!,
      scheduledFor,
      isRecheck: false,
      result: results[index]!,
      now,
    });
  }

  await bumpDailyStats({
    organizationId: row.monitor.organizationId,
    siteId: row.monitor.siteId,
    ok: aggregateOk,
    durationMs: primary.durationMs,
    now,
  });

  const [openIncident] = await db
    .select({ id: uptimeIncidents.id })
    .from(uptimeIncidents)
    .where(
      and(
        eq(uptimeIncidents.siteId, row.monitor.siteId),
        eq(uptimeIncidents.status, "open"),
      ),
    )
    .limit(1);

  let decision = applyUptimeCheckResult(
    {
      consecutiveFailures: row.monitor.consecutiveFailures,
      awaitingRecheck: row.monitor.awaitingRecheck,
      incidentOpen: Boolean(openIncident),
      failureThreshold: row.monitor.failureThreshold,
    },
    aggregateOk,
  );

  if (decision.shouldRecheck) {
    const recheckResults = [];
    for (const url of urls) {
      recheckResults.push(await check(url));
    }
    const recheckOk = recheckResults.every((result) => result.ok);
    const recheckPrimary = recheckResults[0]!;
    await persistCheck({
      organizationId: row.monitor.organizationId,
      siteId: row.monitor.siteId,
      monitorId: row.monitor.id,
      url: row.site.canonicalUrl,
      scheduledFor,
      isRecheck: true,
      result: recheckPrimary,
      now: new Date(),
    });
    decision = applyUptimeCheckResult(
      {
        consecutiveFailures: decision.consecutiveFailures,
        awaitingRecheck: true,
        incidentOpen: Boolean(openIncident),
        failureThreshold: row.monitor.failureThreshold,
      },
      recheckOk,
      { isRecheck: true },
    );
  }

  let incidentId = openIncident?.id ?? null;
  if (decision.openedIncident) {
    const [created] = await db
      .insert(uptimeIncidents)
      .values({
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        monitorId: row.monitor.id,
        status: "open",
        openedAt: now,
        failureCount: decision.consecutiveFailures,
        lastErrorKind: primary.ok ? null : primary.errorKind,
        lastStatusCode: primary.statusCode,
      })
      .onConflictDoNothing()
      .returning({ id: uptimeIncidents.id });
    incidentId = created?.id ?? incidentId;
  }
  if (decision.closedIncident && openIncident) {
    await db
      .update(uptimeIncidents)
      .set({
        status: "closed",
        closedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(uptimeIncidents.id, openIncident.id),
          eq(uptimeIncidents.status, "open"),
        ),
      );
  } else if (decision.incidentOpen && openIncident && !aggregateOk) {
    await db
      .update(uptimeIncidents)
      .set({
        failureCount: sql`${uptimeIncidents.failureCount} + 1`,
        lastErrorKind: primary.ok ? null : primary.errorKind,
        lastStatusCode: primary.statusCode,
        updatedAt: now,
      })
      .where(eq(uptimeIncidents.id, openIncident.id));
  }

  const today = utcDay(now);
  const tlsDays = primary.tlsDaysRemaining;
  const sendTls = shouldSendTlsExpiryAlert(
    tlsDays,
    row.monitor.lastTlsAlertOn,
    today,
    UPTIME_TLS_ALERT_DAYS,
  );

  await db
    .update(uptimeMonitors)
    .set({
      consecutiveFailures: decision.consecutiveFailures,
      awaitingRecheck: decision.awaitingRecheck,
      currentStatus: decision.currentStatus,
      lastCheckAt: now,
      lastSuccessAt: aggregateOk ? now : row.monitor.lastSuccessAt,
      lastFailureAt: aggregateOk ? row.monitor.lastFailureAt : now,
      lastStatusCode: primary.statusCode,
      lastDurationMs: primary.durationMs,
      lastTlsDaysRemaining: tlsDays,
      lastFinalUrl: primary.finalUrl,
      lastTlsAlertOn: sendTls ? today : row.monitor.lastTlsAlertOn,
      updatedAt: now,
    })
    .where(eq(uptimeMonitors.id, row.monitor.id));

  const suppressed = isAlertSuppressed(
    now,
    row.monitor.mutedUntil,
    row.monitor.maintenanceUntil,
  );

  if (!suppressed && decision.openedIncident && incidentId) {
    await enqueueAlertDeliveries({
      organizationId: row.monitor.organizationId,
      siteId: row.monitor.siteId,
      eventKind: "incident-open",
      dedupeKey: `incident-open:${incidentId}`,
      payload: {
        event: "incident-open",
        occurredAt: now.toISOString(),
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        siteName: row.site.name,
        siteUrl: row.site.canonicalUrl,
        summary: `Incident d’indisponibilité ouvert sur ${row.site.name}.`,
        details: {
          statusCode: primary.statusCode,
          errorKind: primary.ok ? null : primary.errorKind,
        },
      },
      now,
    });
  }
  if (!suppressed && decision.closedIncident && incidentId) {
    await enqueueAlertDeliveries({
      organizationId: row.monitor.organizationId,
      siteId: row.monitor.siteId,
      eventKind: "incident-close",
      dedupeKey: `incident-close:${incidentId}`,
      payload: {
        event: "incident-close",
        occurredAt: now.toISOString(),
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        siteName: row.site.name,
        siteUrl: row.site.canonicalUrl,
        summary: `Le site ${row.site.name} est de nouveau disponible.`,
      },
      now,
    });
  }
  if (!suppressed && incidentId && !decision.closedIncident) {
    const [openAlert] = await db
      .select({ id: alertDeliveries.id })
      .from(alertDeliveries)
      .where(eq(alertDeliveries.dedupeKey, `incident-open:${incidentId}`))
      .limit(1);
    if (!openAlert) {
      await enqueueAlertDeliveries({
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        eventKind: "incident-open",
        dedupeKey: `incident-open:${incidentId}`,
        payload: {
          event: "incident-open",
          occurredAt: now.toISOString(),
          organizationId: row.monitor.organizationId,
          siteId: row.monitor.siteId,
          siteName: row.site.name,
          siteUrl: row.site.canonicalUrl,
          summary: `Incident toujours ouvert sur ${row.site.name} après la fenêtre de silence.`,
        },
        now,
      });
    }
  }
  if (!suppressed && sendTls) {
    await enqueueAlertDeliveries({
      organizationId: row.monitor.organizationId,
      siteId: row.monitor.siteId,
      eventKind: "tls-expiry",
      dedupeKey: `tls-expiry:${row.monitor.siteId}:${today}`,
      payload: {
        event: "tls-expiry",
        occurredAt: now.toISOString(),
        organizationId: row.monitor.organizationId,
        siteId: row.monitor.siteId,
        siteName: row.site.name,
        siteUrl: row.site.canonicalUrl,
        summary: `Le certificat TLS de ${row.site.name} expire dans ${tlsDays} jour(s).`,
        details: { tlsDaysRemaining: tlsDays },
      },
      now,
    });
  }

  return { skipped: false, ok: aggregateOk };
}
