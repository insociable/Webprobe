import {
  allowedScanFrequencies,
  clampScanFrequency,
  dailyScanAllowed,
  planFor,
  PlanLimitError,
  requireSiteSeat,
  type ScanFrequency,
} from "@agency-saas/db";
import {
  ScanScheduleInputSchema,
  type ScanScheduleInput,
} from "@agency-saas/contracts";
import { scanSchedules } from "@agency-saas/db";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import { and, eq, sql } from "drizzle-orm";
import { db } from "./database";
import {
  canManageOrganization,
  getSiteForOrganization,
  OrganizationAccessError,
  requireOrganizationAccess,
} from "./organization-site-service";
import { revalidateSiteOwnershipProof } from "./site-verification";

export class ScanScheduleError extends Error {
  constructor(
    message: string,
    readonly code: "site-not-found" | "site-not-active",
  ) {
    super(message);
    this.name = "ScanScheduleError";
  }
}

function nextRunSql(data: {
  frequency: ScanFrequency;
  dayOfWeek: number;
  dayOfMonth?: number;
  minuteOfDay: number;
  timeZone: string;
}) {
  return sql<Date>`public.next_scan_run(
    ${data.frequency},
    ${data.dayOfWeek},
    ${data.dayOfMonth ?? null},
    ${data.minuteOfDay},
    ${data.timeZone},
    now()
  )`;
}

export async function getScanScheduleForSite(
  userId: string,
  organizationId: string,
  siteId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  const site = await getSiteForOrganization(userId, organizationId, siteId);

  if (!site) {
    return null;
  }

  const plan = await planFor(db, organizationId);
  const rows = await db
    .select()
    .from(scanSchedules)
    .where(
      and(
        eq(scanSchedules.organizationId, organizationId),
        eq(scanSchedules.siteId, siteId),
      ),
    )
    .limit(1);

  const schedule = rows[0] ?? null;
  if (schedule) {
    const frequency = clampScanFrequency(schedule.frequency, plan);
    if (frequency !== schedule.frequency) {
      schedule.frequency = frequency;
    }
  }

  return {
    access,
    site,
    plan,
    allowedFrequencies: allowedScanFrequencies(plan),
    schedule,
  };
}

export const getWeeklyScanScheduleForSite = getScanScheduleForSite;

export async function setScanScheduleForSite(
  userId: string,
  organizationId: string,
  siteId: string,
  input: ScanScheduleInput,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can configure scan schedules",
    );
  }

  const site = await getSiteForOrganization(userId, organizationId, siteId);
  if (!site) {
    throw new ScanScheduleError("Site not found", "site-not-found");
  }

  const data = ScanScheduleInputSchema.parse(input);
  const plan = await planFor(db, organizationId);
  if (data.frequency === "daily" && !dailyScanAllowed(plan)) {
    throw new PlanLimitError(
      "Le scan quotidien est réservé aux offres payantes. L’offre gratuite conserve le rythme hebdomadaire ou mensuel.",
    );
  }

  if (data.enabled) {
    await requireSiteSeat(db, organizationId, siteId);
    if (site.status !== "active" || !site.verifiedAt) {
      throw new ScanScheduleError(
        "Site must be verified and active",
        "site-not-active",
      );
    }
    const ownership = await revalidateSiteOwnershipProof({
      organizationId,
      siteId,
    });
    if (!hasCurrentSiteOwnershipProof(ownership)) {
      throw new ScanScheduleError(
        "Site ownership must be reverified",
        "site-not-active",
      );
    }
  }

  const dayOfMonth =
    data.frequency === "monthly" ? (data.dayOfMonth ?? 1) : null;
  const nextRunAt = data.enabled
    ? nextRunSql({ ...data, dayOfMonth: dayOfMonth ?? undefined })
    : null;

  const [schedule] = await db
    .insert(scanSchedules)
    .values({
      organizationId,
      siteId,
      enabled: data.enabled,
      frequency: data.frequency,
      dayOfWeek: data.dayOfWeek,
      dayOfMonth,
      minuteOfDay: data.minuteOfDay,
      timeZone: data.timeZone,
      nextRunAt,
    })
    .onConflictDoUpdate({
      target: scanSchedules.siteId,
      set: {
        organizationId,
        enabled: data.enabled,
        frequency: data.frequency,
        dayOfWeek: data.dayOfWeek,
        dayOfMonth,
        minuteOfDay: data.minuteOfDay,
        timeZone: data.timeZone,
        nextRunAt,
        updatedAt: new Date(),
      },
    })
    .returning();

  if (!schedule) {
    throw new Error("Scan schedule update failed");
  }

  return schedule;
}

export const setWeeklyScanScheduleForSite = setScanScheduleForSite;
