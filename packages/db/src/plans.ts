import { and, asc, eq, sql } from "drizzle-orm";
import type { DatabaseConnection } from "./index.js";
import {
  deepUsage,
  organizationBilling,
  sites,
  memberships,
  users,
} from "./schema.js";

export const hostedPlans = {
  free: { label: "Gratuit", sites: 1, deep: 1 },
  pro: { label: "Pro", sites: 10, deep: 10 },
} as const;
export type Plan = keyof typeof hostedPlans | "community" | "owner";
export const proPriceCents = 3000;

export function plansEnabled() {
  return process.env.WEBPROBE_HOSTED_PLANS === "1";
}

export function uptimePlanLimits(plan: Plan): {
  minIntervalMinutes: 1 | 5 | 15;
  maxExtraUrls: number;
} {
  if (plan === "free") return { minIntervalMinutes: 15, maxExtraUrls: 0 };
  if (plan === "pro") return { minIntervalMinutes: 5, maxExtraUrls: 3 };
  return { minIntervalMinutes: 1, maxExtraUrls: 3 };
}

export const scanFrequencies = ["daily", "weekly", "monthly"] as const;
export type ScanFrequency = (typeof scanFrequencies)[number];

export function dailyScanAllowed(plan: Plan): boolean {
  return plan !== "free";
}

export function allowedScanFrequencies(plan: Plan): ScanFrequency[] {
  return dailyScanAllowed(plan)
    ? ["daily", "weekly", "monthly"]
    : ["weekly", "monthly"];
}

export function clampScanFrequency(
  frequency: string,
  plan: Plan,
): ScanFrequency {
  if (
    frequency === "daily" ||
    frequency === "weekly" ||
    frequency === "monthly"
  ) {
    if (frequency === "daily" && !dailyScanAllowed(plan)) return "weekly";
    return frequency;
  }
  return "weekly";
}

export function clampUptimeIntervalMinutes(
  intervalMinutes: number,
  plan: Plan,
  technicalFloor: number,
): 1 | 5 | 15 | 60 {
  const allowed = [1, 5, 15, 60] as const;
  const minimum = Math.max(
    uptimePlanLimits(plan).minIntervalMinutes,
    technicalFloor,
  );
  const candidate = allowed.find(
    (value) => value >= Math.max(intervalMinutes, minimum),
  );
  return candidate ?? 60;
}

// Both processes must read the same deployment settings. Never take these from a job.
export function deepWorkerConfigured(env: NodeJS.ProcessEnv = process.env) {
  return (
    (env.WEBPROBE_RUNTIME_ENV === "preproduction" ||
      env.WEBPROBE_RUNTIME_ENV === "production") &&
    env.WEBPROBE_INTERNAL_DEEP_WORKER === "enabled"
  );
}

type Reader = Pick<DatabaseConnection["db"], "select">;
type Tx = Parameters<Parameters<DatabaseConnection["db"]["transaction"]>[0]>[0];

export async function planFor(
  db: Reader,
  organizationId: string,
  now = new Date(),
): Promise<Plan> {
  if (!plansEnabled()) return "community";
  // Server-only grant; fail closed unless this workspace is still the verified
  // account's private organization. Never derive owner entitlement from a request.
  if (
    organizationId === process.env.WEBPROBE_OWNER_ORGANIZATION_ID &&
    process.env.WEBPROBE_OWNER_USER_ID
  ) {
    const members = await db
      .select({
        userId: memberships.userId,
        role: memberships.role,
        verified: users.emailVerified,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, organizationId))
      .limit(2);
    if (
      members.length === 1 &&
      members[0]?.userId === process.env.WEBPROBE_OWNER_USER_ID &&
      members[0]?.role === "owner" &&
      members[0]?.verified
    )
      return "owner";
  }
  const [record] = await db
    .select({ until: organizationBilling.proUntil })
    .from(organizationBilling)
    .where(eq(organizationBilling.organizationId, organizationId))
    .limit(1);
  return record?.until && record.until > now ? "pro" : "free";
}

export class PlanLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanLimitError";
  }
}

export function historyStart(plan: Plan, now = new Date()) {
  if (plan === "community" || plan === "owner") return null;
  if (plan === "free") return new Date(now.getTime() - 30 * 86400000);
  const start = new Date(now);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 6);
  const lastDay = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  ).getUTCDate();
  start.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return start;
}

// A downgrade leaves every site readable. Oldest seats retain monitoring.
export async function siteIncluded(
  db: Reader,
  org: string,
  siteId: string,
  plan: Plan,
) {
  if (plan === "community" || plan === "owner") return true;
  const rows = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.organizationId, org))
    .orderBy(asc(sites.createdAt), asc(sites.id))
    .limit(hostedPlans[plan].sites);
  return rows.some((row) => row.id === siteId);
}

export async function requireSiteSeat(
  db: Reader,
  org: string,
  siteId: string,
  now = new Date(),
) {
  const plan = await planFor(db, org, now);
  if (!(await siteIncluded(db, org, siteId, plan)))
    throw new PlanLimitError(
      "Ce site dépasse la capacité de votre offre. Les rapports restent consultables.",
    );
  return plan;
}

export async function reserveSites(tx: Tx, org: string, added: number) {
  if (!plansEnabled() || added === 0) return;
  // Same lock for CSV import and single-site creation, acquired before counting.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${org})::bigint)`);
  const plan = await planFor(tx, org);
  if (plan === "community" || plan === "owner") return;
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(sites)
    .where(eq(sites.organizationId, org));
  const limit = hostedPlans[plan].sites;
  if ((row?.count ?? 0) + added > limit)
    throw new PlanLimitError(
      "Votre offre " +
        hostedPlans[plan].label +
        " permet " +
        limit +
        (limit === 1 ? " site" : " sites") +
        ", y compris en attente de vérification. Aucun ajout effectué.",
    );
}

export function monthKey(now: Date) {
  return now.toISOString().slice(0, 7);
}

export async function reserveDeep(tx: Tx, org: string, plan: Plan, now: Date) {
  if (plan === "community" || plan === "owner") return;
  const [row] = await tx
    .insert(deepUsage)
    .values({ organizationId: org, month: monthKey(now), used: 1 })
    .onConflictDoUpdate({
      target: [deepUsage.organizationId, deepUsage.month],
      set: { used: sql`${deepUsage.used}+1` },
      setWhere: sql`${deepUsage.used}<${hostedPlans[plan].deep}`,
    })
    .returning({ used: deepUsage.used });
  if (!row)
    throw new PlanLimitError(
      "Quota mensuel d’audits approfondis atteint. Renouvellement le 1er du mois à 00 h UTC.",
    );
}

export async function usageFor(db: Reader, org: string, now = new Date()) {
  const [[row], [deep]] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(sites)
      .where(eq(sites.organizationId, org)),
    db
      .select({ used: deepUsage.used })
      .from(deepUsage)
      .where(
        and(
          eq(deepUsage.organizationId, org),
          eq(deepUsage.month, monthKey(now)),
        ),
      ),
  ]);
  return { sites: row?.count ?? 0, deep: deep?.used ?? 0 };
}
