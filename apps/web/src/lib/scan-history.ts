import {
  historyStart,
  deepWorkerConfigured,
  hostedPlans,
  usageFor,
  planFor,
  siteIncluded,
  siteAlertThresholds,
} from "@agency-saas/db";
import { gte, sql } from "drizzle-orm";
import { findings, scanArtifacts, scanCheckRuns, scans } from "@agency-saas/db";
import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import { db } from "./database";
import {
  getSiteForOrganization,
  requireOrganizationAccess,
} from "./organization-site-service";
import { compareScanFindings } from "./scan-comparison";

export async function getSiteScanHistory(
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
  const since = historyStart(plan);
  const [included, usage] = await Promise.all([
    siteIncluded(db, organizationId, siteId, plan),
    plan === "community" || plan === "owner"
      ? null
      : usageFor(db, organizationId),
  ]);
  const deepMessage =
    plan === "community"
      ? null
      : !deepWorkerConfigured()
        ? "L’audit approfondi est indisponible sur cette instance."
        : plan !== "owner" && usage && usage.deep >= hostedPlans[plan].deep
          ? "Quota mensuel d’audits approfondis atteint."
          : null;
  const [threshold] =
    plan === "pro" || plan === "owner"
      ? await db
          .select({ level: siteAlertThresholds.minimumSeverity })
          .from(siteAlertThresholds)
          .where(
            and(
              eq(siteAlertThresholds.membershipId, access.membershipId),
              eq(siteAlertThresholds.siteId, siteId),
            ),
          )
      : [];
  const historyQuery = db
    .select({
      id: scans.id,
      status: scans.status,
      trigger: scans.trigger,
      scanMode: scans.scanMode,
      pageCount: scans.pageCount,
      summary: sql<
        Record<string, unknown>
      >`jsonb_build_object('findingCount', ${scans.summary}->'findingCount')`,
      queuedAt: scans.queuedAt,
      startedAt: scans.startedAt,
      completedAt: scans.completedAt,
    })
    .from(scans)
    .where(
      and(
        eq(scans.organizationId, organizationId),
        eq(scans.siteId, siteId),
        since ? gte(scans.queuedAt, since) : undefined,
      ),
    )
    .orderBy(desc(scans.queuedAt), desc(scans.id));
  const recentScans = await (plan === "owner"
    ? historyQuery
    : historyQuery.limit(
        plan === "community" ? 20 : plan === "pro" ? 200 : 100,
      ));

  return {
    access,
    site,
    scans: recentScans,
    plan,
    included,
    deepMessage,
    threshold:
      plan === "free"
        ? "medium"
        : (threshold?.level ?? access.scanAlertMinimumSeverity),
  };
}

export async function getScanDetailsForSite(
  userId: string,
  organizationId: string,
  siteId: string,
  scanId: string,
  baselineScanId?: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);

  const site = await getSiteForOrganization(userId, organizationId, siteId);
  if (!site) {
    return null;
  }

  const since = historyStart(await planFor(db, organizationId));
  const scanRows = await db
    .select()
    .from(scans)
    .where(
      and(
        eq(scans.id, scanId),
        eq(scans.organizationId, organizationId),
        eq(scans.siteId, siteId),
      ),
    )
    .limit(1);

  const scan = scanRows[0];
  if (!scan) {
    return null;
  }

  const scanFindings = await db
    .select()
    .from(findings)
    .where(
      and(
        eq(findings.organizationId, organizationId),
        eq(findings.scanId, scanId),
      ),
    )
    .orderBy(findings.createdAt);

  const checkRuns = await db
    .select()
    .from(scanCheckRuns)
    .where(eq(scanCheckRuns.scanId, scanId))
    .orderBy(scanCheckRuns.startedAt);

  const [screenshotArtifact] = await db
    .select({ id: scanArtifacts.id })
    .from(scanArtifacts)
    .where(
      and(
        eq(scanArtifacts.organizationId, organizationId),
        eq(scanArtifacts.siteId, siteId),
        eq(scanArtifacts.scanId, scanId),
        eq(scanArtifacts.kind, "primary-screenshot"),
      ),
    )
    .limit(1);

  let comparison = null;
  let comparisonError: string | null = null;
  let availableBaselines: {
    id: string;
    completedAt: Date | null;
    status: string;
  }[] = [];
  const validBaselineId =
    !baselineScanId ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      baselineScanId,
    );
  if (!validBaselineId) {
    comparisonError = "Identifiant de scan de référence invalide.";
  }

  if (scan.status === "completed" && scan.completedAt) {
    availableBaselines = await db
      .select({
        id: scans.id,
        completedAt: scans.completedAt,
        status: scans.status,
      })
      .from(scans)
      .where(
        and(
          eq(scans.organizationId, organizationId),
          eq(scans.siteId, siteId),
          eq(scans.scanMode, scan.scanMode),
          since ? gte(scans.queuedAt, since) : undefined,
          eq(scans.status, "completed"),
          isNotNull(scans.completedAt),
          lt(scans.completedAt, scan.completedAt),
        ),
      )
      .orderBy(desc(scans.completedAt), desc(scans.queuedAt))
      .limit(50);
    const [previousScan] = validBaselineId
      ? await db
          .select({
            id: scans.id,
            completedAt: scans.completedAt,
            summary: scans.summary,
            status: scans.status,
          })
          .from(scans)
          .where(
            and(
              ...(baselineScanId ? [eq(scans.id, baselineScanId)] : []),
              eq(scans.organizationId, organizationId),
              eq(scans.siteId, siteId),
              eq(scans.scanMode, scan.scanMode),
              since ? gte(scans.queuedAt, since) : undefined,
              eq(scans.status, "completed"),
              isNotNull(scans.completedAt),
              lt(scans.completedAt, scan.completedAt),
            ),
          )
          .orderBy(desc(scans.completedAt), desc(scans.queuedAt))
          .limit(1)
      : [];

    if (validBaselineId && baselineScanId && !previousScan) {
      comparisonError =
        "Le scan de référence sélectionné est indisponible ou non comparable. Choisissez un autre scan ou revenez au scan précédent.";
    } else if (previousScan) {
      const previousFindings = await db
        .select()
        .from(findings)
        .where(
          and(
            eq(findings.organizationId, organizationId),
            eq(findings.scanId, previousScan.id),
          ),
        )
        .orderBy(findings.createdAt);

      comparison = {
        previousScanId: previousScan.id,
        previousCompletedAt: previousScan.completedAt,
        previousStatus: previousScan.status,
        selected: Boolean(baselineScanId),
        ...compareScanFindings(scanFindings, previousFindings, {
          current: scan.summary,
          previous: previousScan.summary,
        }),
      };
    }
  }

  return {
    access,
    site,
    scan,
    findings: scanFindings,
    checkRuns,
    comparison,
    comparisonError,
    availableBaselines,
    screenshotAvailable: Boolean(screenshotArtifact),
  };
}
