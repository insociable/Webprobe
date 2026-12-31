import {
  OrganizationReadSchema,
  ScanResultSchema,
  SiteReadSchema,
} from "@agency-saas/contracts";
import { findings, scans, sites } from "@agency-saas/db";
import { and, asc, eq } from "drizzle-orm";
import { db } from "./database";
import { buildCsvDocument, type CsvSeparator } from "./csv";
import {
  OrganizationAccessError,
  requireOrganizationAccess,
} from "./organization-site-service";

const SITE_STATUS_LABELS = {
  pending_verification: "En attente de vérification",
  active: "Actif",
  paused: "En pause",
} as const;

const SCAN_MODE_LABELS = {
  public_audit: "Audit public",
  verified_monitoring: "Monitoring",
  verified_deep_audit: "Audit approfondi",
} as const;

const SEVERITY_LABELS = {
  info: "Information",
  low: "Faible",
  medium: "Moyenne",
  high: "Élevée",
  critical: "Critique",
} as const;

function formatDate(value: Date | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(value);
}

export async function exportOrganizationSitesCsv(input: {
  userId: string;
  organizationId: string;
  separator: CsvSeparator;
}): Promise<{ filename: string; body: string }> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success
  ) {
    throw new OrganizationAccessError();
  }
  const access = await requireOrganizationAccess(
    input.userId,
    input.organizationId,
  );
  const rows = await db
    .select({
      name: sites.name,
      canonicalUrl: sites.canonicalUrl,
      status: sites.status,
      verifiedAt: sites.verifiedAt,
      createdAt: sites.createdAt,
    })
    .from(sites)
    .where(eq(sites.organizationId, input.organizationId))
    .orderBy(asc(sites.createdAt), asc(sites.id));

  return {
    filename: `webprobe-sites-${input.organizationId}.csv`,
    body: buildCsvDocument(
      ["Organisation", "Nom", "URL", "Statut", "Vérifié le", "Créé le"],
      rows.map((row) => [
        access.organizationName,
        row.name,
        row.canonicalUrl,
        SITE_STATUS_LABELS[row.status],
        formatDate(row.verifiedAt),
        formatDate(row.createdAt),
      ]),
      input.separator,
    ),
  };
}

export async function exportScanFindingsCsv(input: {
  userId: string;
  organizationId: string;
  siteId: string;
  scanId: string;
  separator: CsvSeparator;
}): Promise<{ filename: string; body: string }> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success ||
    !SiteReadSchema.shape.id.safeParse(input.siteId).success ||
    !ScanResultSchema.shape.scanId.safeParse(input.scanId).success
  ) {
    throw new OrganizationAccessError();
  }
  await requireOrganizationAccess(input.userId, input.organizationId);

  const [scan] = await db
    .select({
      id: scans.id,
      scanMode: scans.scanMode,
      completedAt: scans.completedAt,
      queuedAt: scans.queuedAt,
      siteName: sites.name,
      siteUrl: sites.canonicalUrl,
    })
    .from(scans)
    .innerJoin(sites, eq(sites.id, scans.siteId))
    .where(
      and(
        eq(scans.id, input.scanId),
        eq(scans.organizationId, input.organizationId),
        eq(scans.siteId, input.siteId),
        eq(sites.organizationId, input.organizationId),
      ),
    )
    .limit(1);

  if (!scan) {
    throw new OrganizationAccessError();
  }

  const rows = await db
    .select({
      severity: findings.severity,
      category: findings.category,
      code: findings.code,
      title: findings.title,
      pageUrl: findings.pageUrl,
      fingerprint: findings.fingerprint,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .where(
      and(
        eq(findings.organizationId, input.organizationId),
        eq(findings.scanId, input.scanId),
      ),
    )
    .orderBy(asc(findings.createdAt), asc(findings.id));

  return {
    filename: `webprobe-constats-${input.scanId}.csv`,
    body: buildCsvDocument(
      [
        "Site",
        "URL du site",
        "Mode",
        "Scan",
        "Gravité",
        "Catégorie",
        "Code",
        "Titre",
        "Page",
        "Empreinte",
        "Date",
      ],
      rows.map((row) => [
        scan.siteName,
        scan.siteUrl,
        SCAN_MODE_LABELS[scan.scanMode],
        scan.id,
        SEVERITY_LABELS[row.severity],
        row.category,
        row.code,
        row.title,
        row.pageUrl ?? "",
        row.fingerprint,
        formatDate(row.createdAt),
      ]),
      input.separator,
    ),
  };
}
