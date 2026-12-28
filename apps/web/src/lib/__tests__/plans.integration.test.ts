import { monthlyReport, availableMonths } from "../monthly-report";
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import {
  scans,
  findings,
  users,
  memberships,
  organizations,
  organizationBilling,
  planFor,
  usageFor,
  reserveDeep,
  PlanLimitError,
  siteIncluded,
  sites,
  siteAlertThresholds,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { db } from "../database";
import { createSiteForOrganization } from "../organization-site-service";
import { confirmSiteImport } from "../site-csv-import";
import { updateReportBranding } from "../report-branding";
import { setScanAlertPreferences } from "../scan-alert-preferences";

const suite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
suite("Hosted plan enforcement", () => {
  async function fixture(fn: (owner: string, org: string) => Promise<void>) {
    const owner = randomUUID(),
      org = randomUUID();
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
    try {
      await db.insert(users).values({
        id: owner,
        email: owner + "@example.invalid",
        displayName: "Pilot",
      });
      await db.insert(organizations).values({ id: org, name: "Pilot" });
      await db
        .insert(memberships)
        .values({ organizationId: org, userId: owner, role: "owner" });
      await fn(owner, org);
    } finally {
      vi.unstubAllEnvs();
      await db.delete(organizations).where(eq(organizations.id, org));
      await db.delete(users).where(eq(users.id, owner));
    }
  }
  it("scopes reports by site, tenant, month and scan mode and excludes failed results", () =>
    fixture(async (owner, org) => {
      const now = new Date("2026-12-28T17:00:00Z");
      const site = await createSiteForOrganization(owner, org, {
        name: "Test",
        canonicalUrl: "https://monthly.example/",
      });
      const read = () => monthlyReport(owner, org, site.id, undefined, now);
      expect(await read()).toBeNull();
      await db
        .insert(organizationBilling)
        .values({
          organizationId: org,
          customerId: randomUUID(),
          proUntil: new Date("2027-01-01"),
        });
      expect(availableMonths(new Date("2027-01-31"))[1]?.key).toBe("2026-12");
      expect(
        await monthlyReport(randomUUID(), org, site.id, undefined, now),
      ).toBeNull();
      expect(
        await monthlyReport(owner, org, randomUUID(), undefined, now),
      ).toBeNull();
      expect(
        await monthlyReport(owner, org, site.id, "2026-06", now),
      ).toBeNull();
      expect(
        await monthlyReport(owner, org, site.id, "2026-13", now),
      ).toBeNull();
      const base = {
        organizationId: org,
        siteId: site.id,
        trigger: "manual" as const,
        status: "completed" as const,
      };
      const rows = await db
        .insert(scans)
        .values([
          { ...base, queuedAt: new Date("2026-11-30T23:59:59Z") },
          { ...base, queuedAt: new Date("2026-12-01T00:00:00Z") },
          { ...base, queuedAt: new Date("2026-12-04T00:00:00Z") },
          {
            ...base,
            queuedAt: new Date("2026-12-10T00:00:00Z"),
            scanMode: "public_audit",
          },
          { ...base, queuedAt: now, status: "failed" },
        ])
        .returning();
      await db
        .insert(findings)
        .values(
          rows.map((row) => ({
            organizationId: org,
            scanId: row.id,
            title: "Test",
            category: "test",
            severity: "high" as const,
            code: "test",
            fingerprint: randomUUID(),
          })),
        );
      const report = await read();
      expect(report?.completed).toBe(3);
      expect(report?.failed).toBe(1);
      expect(report?.modes.map((m) => m.count)).toEqual([2, 1]);
      expect(report?.modes[0]?.last.major).toBe(1);
      expect(report?.priorities.map((f) => f.scanId).sort()).toEqual(
        [rows[2].id, rows[3].id].sort(),
      );
    }));
  it("serializes CSV and single creates and never partially inserts", () =>
    fixture(async (owner, org) => {
      const created = await Promise.allSettled([
        createSiteForOrganization(owner, org, {
          name: "One",
          canonicalUrl: "https://one.example/",
        }),
        confirmSiteImport(owner, org, "url,name\nhttps://two.example/,Two"),
      ]);
      expect(created.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      expect(
        created.find((x) => x.status === "rejected")?.reason,
      ).toBeInstanceOf(PlanLimitError);
      expect(await usageFor(db, org)).toEqual({ sites: 1, deep: 0 });
      await expect(
        updateReportBranding(owner, org, {
          brandName: "Démo",
          accentColor: "#112233",
        }),
      ).rejects.toThrow(PlanLimitError);
      await db.insert(organizationBilling).values({
        organizationId: org,
        customerId: randomUUID(),
        proUntil: new Date(Date.now() + 3600000),
      });
      const csv =
        "url,name\n" +
        Array.from(
          { length: 10 },
          (_, i) => "https://csv" + i + ".example/,Site " + i,
        ).join("\n");
      await expect(confirmSiteImport(owner, org, csv)).rejects.toThrow(
        PlanLimitError,
      );
      expect((await usageFor(db, org)).sites).toBe(1);
      await confirmSiteImport(
        owner,
        org,
        csv.split("\n").slice(0, 10).join("\n"),
      );
      expect((await usageFor(db, org)).sites).toBe(10);
      const all = await db
        .select()
        .from(sites)
        .where(eq(sites.organizationId, org))
        .orderBy(sites.createdAt, sites.id);
      await setScanAlertPreferences(
        owner,
        org,
        { enabled: true, minimumSeverity: "high" },
        all[1].id,
      );
      const prefs = await db
        .select()
        .from(siteAlertThresholds)
        .where(eq(siteAlertThresholds.siteId, all[1].id));
      expect(prefs[0].minimumSeverity).toBe("high");
      await expect(
        setScanAlertPreferences(
          owner,
          org,
          { enabled: false, minimumSeverity: "critical" },
          randomUUID(),
        ),
      ).rejects.toThrow();
      const after = await planFor(db, org, new Date(Date.now() + 7200000));
      expect(after).toBe("free");
      expect(await siteIncluded(db, org, all[0].id, after)).toBe(true);
      expect(await siteIncluded(db, org, all[1].id, after)).toBe(false);
      expect((await usageFor(db, org)).sites).toBe(10);
    }));
  it("charges a slot only on commit and keeps usage on upgrades", () =>
    fixture(async (_, org) => {
      const now = new Date("2026-12-31T23:59:00Z");
      await expect(
        db.transaction(async (tx) => {
          await reserveDeep(tx, org, "free", now);
          throw new Error("dispatch failed");
        }),
      ).rejects.toThrow("dispatch failed");
      expect((await usageFor(db, org, now)).deep).toBe(0);
      const start = () =>
        db.transaction((tx) => reserveDeep(tx, org, "free", now));
      expect(
        (await Promise.allSettled([start(), start()])).filter(
          (x) => x.status === "fulfilled",
        ),
      ).toHaveLength(1);
      await db.transaction((tx) => reserveDeep(tx, org, "pro", now));
      expect((await usageFor(db, org, now)).deep).toBe(2);
      expect(
        (await usageFor(db, org, new Date("2027-01-01T00:00:00Z"))).deep,
      ).toBe(0);
      vi.stubEnv("WEBPROBE_HOSTED_PLANS", "0");
      expect(await planFor(db, org)).toBe("community");
    }));
});
