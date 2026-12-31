import {
  allowedUptimeIntervals,
  isAllowedUptimeInterval,
  UPTIME_MAX_EXTRA_URLS,
  type UptimeMonitorUpdate,
  UptimeMonitorUpdateSchema,
} from "@agency-saas/contracts";
import {
  uptimeChecks,
  uptimeDailyStats,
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
      | "invalid-url",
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

  const recentChecks = monitor
    ? await db
        .select({
          ok: uptimeChecks.ok,
          durationMs: uptimeChecks.durationMs,
          checkedAt: uptimeChecks.checkedAt,
          statusCode: uptimeChecks.statusCode,
        })
        .from(uptimeChecks)
        .where(
          and(
            eq(uptimeChecks.siteId, siteId),
            eq(uptimeChecks.organizationId, organizationId),
            gte(uptimeChecks.checkedAt, since24h),
            eq(uptimeChecks.isRecheck, false),
          ),
        )
        .orderBy(desc(uptimeChecks.checkedAt))
        .limit(288)
    : [];

  const daily = monitor
    ? await db
        .select()
        .from(uptimeDailyStats)
        .where(
          and(
            eq(uptimeDailyStats.siteId, siteId),
            eq(uptimeDailyStats.organizationId, organizationId),
            gte(uptimeDailyStats.day, since30d.toISOString().slice(0, 10)),
          ),
        )
    : [];

  const checks24 = recentChecks;
  const success24 = checks24.filter((row) => row.ok).length;
  const durationSamples = checks24.filter((row) => row.durationMs !== null);
  const avgResponseMs =
    durationSamples.length === 0
      ? null
      : Math.round(
          durationSamples.reduce((sum, row) => sum + (row.durationMs ?? 0), 0) /
            durationSamples.length,
        );

  const day7 = since7d.toISOString().slice(0, 10);
  const stats7 = daily.filter((row) => row.day >= day7);
  const sum = (rows: typeof daily, key: "checksTotal" | "checksSuccess") =>
    rows.reduce((total, row) => total + row[key], 0);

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

  return {
    access,
    site,
    monitor: monitor ?? null,
    allowedIntervals: allowedUptimeIntervals(process.env),
    uptime24h: percent(success24, checks24.length),
    uptime7d: percent(sum(stats7, "checksSuccess"), sum(stats7, "checksTotal")),
    uptime30d: percent(sum(daily, "checksSuccess"), sum(daily, "checksTotal")),
    avgResponseMs,
    sparkline: [...recentChecks]
      .reverse()
      .map((row) => row.durationMs ?? 0)
      .slice(-48),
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
  if (!isAllowedUptimeInterval(data.intervalMinutes, process.env)) {
    throw new UptimeMonitorError("Interval is not allowed", "invalid-interval");
  }
  if (data.extraUrls.length > UPTIME_MAX_EXTRA_URLS) {
    throw new UptimeMonitorError("Too many extra URLs", "invalid-url");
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
