import { findings, monthKey, planFor, scans, sites } from "@agency-saas/db";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "./database";
import { getOrganizationAccess } from "./organization-site-service";

const monthFormatter = new Intl.DateTimeFormat("fr-FR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function availableMonths(now = new Date()) {
  return Array.from({ length: 6 }, (_, offset) => {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1),
    );
    const end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset + 1, 1),
    );
    return {
      key: monthKey(start),
      label: monthFormatter.format(start),
      start,
      end,
    };
  });
}

export async function monthlyReport(
  userId: string,
  org: string,
  siteId: string,
  month?: string,
  now = new Date(),
) {
  const months = availableMonths(now);
  const period =
    month === undefined
      ? months[0]
      : months.find((entry) => entry.key === month);
  if (!period) return null;
  const access = await getOrganizationAccess(userId, org);
  if (!access || (await planFor(db, org, now)) === "free") return null;
  const [site] = await db
    .select({ name: sites.name, url: sites.canonicalUrl })
    .from(sites)
    .where(and(eq(sites.organizationId, org), eq(sites.id, siteId)));
  if (!site) return null;
  const scope = and(
    eq(scans.organizationId, org),
    eq(scans.siteId, siteId),
    gte(scans.queuedAt, period.start),
    lt(scans.queuedAt, period.end),
  );
  // Aggregate on the server. Keep just the first and last successful run per mode.
  const [states, runs] = await Promise.all([
    db
      .select({ status: scans.status, count: sql<number>`count(*)::int` })
      .from(scans)
      .where(scope)
      .groupBy(scans.status),
    db
      .select({
        id: scans.id,
        mode: scans.scanMode,
        at: scans.queuedAt,
        pages: scans.pageCount,
        total: sql<number>`count(${findings.id})::int`,
        major: sql<number>`(count(*) filter (where ${findings.severity} in ('high','critical')))::int`,
      })
      .from(scans)
      .leftJoin(
        findings,
        and(eq(findings.scanId, scans.id), eq(findings.organizationId, org)),
      )
      .where(and(scope, eq(scans.status, "completed")))
      .groupBy(scans.id)
      .orderBy(asc(scans.queuedAt), asc(scans.id)),
  ]);
  const modes = [...new Set(runs.map((run) => run.mode))].map((mode) => {
    const list = runs.filter((run) => run.mode === mode);
    return { mode, count: list.length, first: list[0]!, last: list.at(-1)! };
  });
  const latest = modes.map((m) => m.last.id);
  const priorities = latest.length
    ? await db
        .select({
          title: findings.title,
          level: findings.severity,
          scanId: findings.scanId,
        })
        .from(findings)
        .where(
          and(
            eq(findings.organizationId, org),
            inArray(findings.scanId, latest),
            inArray(findings.severity, ["critical", "high"]),
          ),
        )
        .orderBy(
          sql`case when ${findings.severity}='critical' then 0 else 1 end`,
          desc(findings.createdAt),
          asc(findings.id),
        )
        .limit(5)
    : [];
  const count = (status: typeof scans.$inferSelect.status) =>
    states.find((s) => s.status === status)?.count ?? 0;
  return {
    brand: access.reportBrandName,
    accent: access.reportAccentColor,
    site,
    months,
    period,
    modes,
    priorities,
    completed: count("completed"),
    failed: count("failed"),
    cancelled: count("cancelled"),
    inProgress: count("running") + count("queued"),
  };
}
