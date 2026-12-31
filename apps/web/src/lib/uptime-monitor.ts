import {
  allowedUptimeIntervals,
  isAllowedUptimeInterval,
  resolveUptimeMinIntervalMinutes,
  UPTIME_MAX_EXTRA_URLS,
  type UptimeMonitorUpdate,
  UptimeMonitorUpdateSchema,
} from "@agency-saas/contracts";
import {
  planFor,
  uptimePlanLimits,
  uptimeChecks,
  uptimeIncidents,
  uptimeMonitors,
} from "@agency-saas/db";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "./database";
import {
  canManageOrganization,
  getSiteForOrganization,
  OrganizationAccessError,
  requireOrganizationAccess,
} from "./organization-site-service";

export class UptimeMonitorError extends Error {
  constructor(
    message: string,
    readonly code:
      | "site-not-found"
      | "site-not-verified"
      | "invalid-interval"
      | "invalid-url"
      | "plan-limit",
  ) {
    super(message);
    this.name = "UptimeMonitorError";
  }
}

function extraUrlAllowed(siteCanonicalUrl: string, extraUrl: string): boolean {
  try {
    const site = new URL(siteCanonicalUrl);
    const extra = new URL(extraUrl);
    if (extra.protocol !== "http:" && extra.protocol !== "https:") return false;
    const siteHost = site.hostname.toLowerCase().replace(/\.$/, "");
    const extraHost = extra.hostname.toLowerCase().replace(/\.$/, "");
    return extraHost === siteHost || extraHost.endsWith(`.${siteHost}`);
  } catch {
    return false;
  }
}

function percent(success: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((success / total) * 10_000) / 100;
}

export async function getSiteAvailability(
  userId: string,
  organizationId: string,
  siteId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  const site = await getSiteForOrganization(userId, organizationId, siteId);
  if (!site) return null;

  const [monitor] = await db
    .select()
    .from(uptimeMonitors)
    .where(
      and(
        eq(uptimeMonitors.organizationId, organizationId),
        eq(uptimeMonitors.siteId, siteId),
      ),
    )
    .limit(1);

  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 60 * 60_000);
  const since7d = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
  const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
  const homeUrl = site.canonicalUrl;

  async function windowStats(since: Date) {
    const [row] = await db
      .select({
        total: sql<number>`count(*)::int`,
        success: sql<number>`count(*) filter (where ${uptimeChecks.ok} = true)::int`,
        avgDuration: sql<number>`avg(${uptimeChecks.durationMs})::int`,
      })
      .from(uptimeChecks)
      .where(
        and(
          eq(uptimeChecks.siteId, siteId),
          eq(uptimeChecks.organizationId, organizationId),
          eq(uptimeChecks.isRecheck, false),
          eq(uptimeChecks.url, homeUrl),
          gte(uptimeChecks.checkedAt, since),
        ),
      );
    return {
      total: Number(row?.total ?? 0),
      success: Number(row?.success ?? 0),
      avgDuration:
        row?.avgDuration === null || row?.avgDuration === undefined
          ? null
          : Number(row.avgDuration),
    };
  }

  const stats24 = monitor ? await windowStats(since24h) : null;
  const stats7 = monitor ? await windowStats(since7d) : null;
  const stats30 = monitor ? await windowStats(since30d) : null;

  const sparklineRows = monitor
    ? await db
        .select({
          durationMs: uptimeChecks.durationMs,
        })
        .from(uptimeChecks)
        .where(
          and(
            eq(uptimeChecks.siteId, siteId),
            eq(uptimeChecks.organizationId, organizationId),
            eq(uptimeChecks.isRecheck, false),
            eq(uptimeChecks.url, homeUrl),
            gte(uptimeChecks.checkedAt, since24h),
          ),
        )
        .orderBy(desc(uptimeChecks.checkedAt))
        .limit(48)
    : [];

  const incidents = monitor
    ? await db
        .select()
        .from(uptimeIncidents)
        .where(
          and(
            eq(uptimeIncidents.siteId, siteId),
            eq(uptimeIncidents.organizationId, organizationId),
          ),
        )
        .orderBy(desc(uptimeIncidents.openedAt))
        .limit(20)
    : [];

  const plan = await planFor(db, organizationId);
  const limits = uptimePlanLimits(plan);
  const floor = resolveUptimeMinIntervalMinutes(process.env);
  const allowedIntervals = allowedUptimeIntervals(process.env).filter(
    (value) => value >= Math.max(limits.minIntervalMinutes, floor),
  );

  return {
    access,
    site,
    monitor: monitor ?? null,
    allowedIntervals,
    maxExtraUrls: limits.maxExtraUrls,
    planMinIntervalMinutes: Math.max(limits.minIntervalMinutes, floor),
    uptime24h: stats24 ? percent(stats24.success, stats24.total) : null,
    uptime7d: stats7 ? percent(stats7.success, stats7.total) : null,
    uptime30d: stats30 ? percent(stats30.success, stats30.total) : null,
    avgResponseMs: stats24?.avgDuration ?? null,
    sparkline: [...sparklineRows].reverse().map((row) => row.durationMs ?? 0),
    incidents,
    ownershipCurrent: hasCurrentSiteOwnershipProof(site),
  };
}

export async function updateSiteAvailability(
  userId: string,
  organizationId: string,
  siteId: string,
  input: UptimeMonitorUpdate,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can configure availability checks",
    );
  }
  const site = await getSiteForOrganization(userId, organizationId, siteId);
  if (!site) {
    throw new UptimeMonitorError("Site not found", "site-not-found");
  }
  if (!hasCurrentSiteOwnershipProof(site)) {
    throw new UptimeMonitorError(
      "Site ownership is required",
      "site-not-verified",
    );
  }

  const data = UptimeMonitorUpdateSchema.parse(input);
  const plan = await planFor(db, organizationId);
  const limits = uptimePlanLimits(plan);
  const floor = resolveUptimeMinIntervalMinutes(process.env);
  if (
    !isAllowedUptimeInterval(data.intervalMinutes, process.env) ||
    data.intervalMinutes < Math.max(limits.minIntervalMinutes, floor)
  ) {
    throw new UptimeMonitorError("Interval is not allowed", "invalid-interval");
  }
  if (
    data.extraUrls.length > Math.min(UPTIME_MAX_EXTRA_URLS, limits.maxExtraUrls)
  ) {
    throw new UptimeMonitorError("Too many extra URLs", "plan-limit");
  }
  for (const extra of data.extraUrls) {
    if (!extraUrlAllowed(site.canonicalUrl, extra)) {
      throw new UptimeMonitorError(
        "Extra URL must belong to the verified host",
        "invalid-url",
      );
    }
  }

  const now = new Date();
  const [existing] = await db
    .select({ id: uptimeMonitors.id })
    .from(uptimeMonitors)
    .where(eq(uptimeMonitors.siteId, siteId))
    .limit(1);

  const values = {
    organizationId,
    siteId,
    enabled: data.enabled,
    intervalMinutes: data.intervalMinutes,
    extraUrls: data.extraUrls,
    mutedUntil: data.mutedUntil ? new Date(data.mutedUntil) : null,
    maintenanceUntil: data.maintenanceUntil
      ? new Date(data.maintenanceUntil)
      : null,
    currentStatus: data.enabled ? "unknown" : "paused",
    nextCheckAt: data.enabled ? now : null,
    updatedAt: now,
  };

  if (!existing) {
    const [created] = await db
      .insert(uptimeMonitors)
      .values(values)
      .returning();
    return created;
  }

  const [updated] = await db
    .update(uptimeMonitors)
    .set({
      enabled: data.enabled,
      intervalMinutes: data.intervalMinutes,
      extraUrls: data.extraUrls,
      mutedUntil: values.mutedUntil,
      maintenanceUntil: values.maintenanceUntil,
      currentStatus: data.enabled
        ? sql`case when ${uptimeMonitors.currentStatus} = 'paused' then 'unknown' else ${uptimeMonitors.currentStatus} end`
        : "paused",
      nextCheckAt: data.enabled ? now : null,
      updatedAt: now,
    })
    .where(
      and(
        eq(uptimeMonitors.id, existing.id),
        eq(uptimeMonitors.organizationId, organizationId),
      ),
    )
    .returning();
  return updated;
}

export async function listDownSitesForOrganizations(organizationIds: string[]) {
  if (organizationIds.length === 0) return [];
  return db
    .select({
      siteId: uptimeMonitors.siteId,
      organizationId: uptimeMonitors.organizationId,
      currentStatus: uptimeMonitors.currentStatus,
    })
    .from(uptimeMonitors)
    .where(
      and(
        eq(uptimeMonitors.currentStatus, "down"),
        inArray(uptimeMonitors.organizationId, organizationIds),
      ),
    );
}
