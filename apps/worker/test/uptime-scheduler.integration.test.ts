import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { organizations, sites, uptimeMonitors } from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import {
  claimDueUptimeMonitors,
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
});
