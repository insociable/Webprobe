import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { organizations, sites, uptimeMonitors } from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import {
  claimDueUptimeMonitors,
  clampUptimeMonitorsToPlans,
  ensureUptimeMonitors,
} from "../src/uptime-scheduler.js";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterAll(async () => {
  await closeDatabase();
});

async function createVerifiedSite() {
  const { db } = getDatabase();
  const organizationId = randomUUID();
  const siteId = randomUUID();
  await db.insert(organizations).values({
    id: organizationId,
    name: "Uptime scheduler test",
  });
  await db.insert(sites).values({
    id: siteId,
    organizationId,
    name: "Uptime target",
    canonicalUrl: "https://example.com/",
    status: "active",
    verifiedAt: new Date(),
    ownershipTokenHash: "a".repeat(64),
    ownershipRecordName: "_agency-monitor.example.com",
    ownershipOrigin: "https://example.com",
    ownershipGeneration: randomUUID(),
    ownershipVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipRevalidatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipExpiresAt: new Date(Date.now() + 365 * 86400000),
  });
  return { organizationId, siteId };
}

describeDatabase("uptime scheduler idempotence", () => {
  it("creates one monitor per verified site and claims a due slot only once", async () => {
    const { db } = getDatabase();
    const fixture = await createVerifiedSite();
    const now = new Date("2026-12-31T12:00:00.000Z");
    try {
      expect(await ensureUptimeMonitors(now)).toBeGreaterThanOrEqual(1);
      expect(await ensureUptimeMonitors(now)).toBe(0);

      await db
        .update(uptimeMonitors)
        .set({ nextCheckAt: new Date(now.getTime() - 1000) })
        .where(eq(uptimeMonitors.siteId, fixture.siteId));

      const first = await claimDueUptimeMonitors(now);
      const second = await claimDueUptimeMonitors(now);
      expect(first.some((job) => job.siteId === fixture.siteId)).toBe(true);
      expect(second.some((job) => job.siteId === fixture.siteId)).toBe(false);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, fixture.organizationId));
    }
  });

  it("creates a monitor for a verified site even after 100 unverified sites", async () => {
    const { db } = getDatabase();
    const organizationId = randomUUID();
    const verifiedId = randomUUID();
    await db.insert(organizations).values({
      id: organizationId,
      name: "Uptime unverified batch",
    });
    const unverified = Array.from({ length: 101 }, (_, index) => ({
      id: randomUUID(),
      organizationId,
      name: `Pending ${index}`,
      canonicalUrl: `https://pending-${index}.example/`,
      status: "pending_verification" as const,
      createdAt: new Date("2020-01-01T00:00:00.000Z"),
    }));
    try {
      await db.insert(sites).values(unverified);
      await db.insert(sites).values({
        id: verifiedId,
        organizationId,
        name: "Verified later",
        canonicalUrl: "https://verified-later.example/",
        status: "active",
        verifiedAt: new Date(),
        ownershipTokenHash: "a".repeat(64),
        ownershipRecordName: "_agency-monitor.verified-later.example",
        ownershipOrigin: "https://verified-later.example",
        ownershipGeneration: randomUUID(),
        ownershipVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
        ownershipRevalidatedAt: new Date("2026-01-01T00:00:00.000Z"),
        ownershipExpiresAt: new Date(Date.now() + 365 * 86400000),
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
      });
      await ensureUptimeMonitors(new Date(), 100);
      const monitors = await db
        .select({ siteId: uptimeMonitors.siteId })
        .from(uptimeMonitors)
        .where(eq(uptimeMonitors.siteId, verifiedId));
      expect(monitors).toHaveLength(1);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
    }
  });

  it("keeps extra URLs stored when a plan would hide them", async () => {
    const { db } = getDatabase();
    const fixture = await createVerifiedSite();
    try {
      await ensureUptimeMonitors(new Date());
      await db
        .update(uptimeMonitors)
        .set({
          extraUrls: [
            "https://a.example.com/",
            "https://b.example.com/",
            "https://c.example.com/",
          ],
        })
        .where(eq(uptimeMonitors.siteId, fixture.siteId));
      await clampUptimeMonitorsToPlans(new Date());
      const [monitor] = await db
        .select({ extraUrls: uptimeMonitors.extraUrls })
        .from(uptimeMonitors)
        .where(eq(uptimeMonitors.siteId, fixture.siteId));
      expect(monitor?.extraUrls).toHaveLength(3);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, fixture.organizationId));
    }
  });
});
