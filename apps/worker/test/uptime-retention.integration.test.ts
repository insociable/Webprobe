import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  alertDeliveries,
  notificationChannels,
  organizations,
  sites,
  uptimeChecks,
  uptimeIncidents,
  uptimeMonitors,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import { purgeExpiredUptimeHistory } from "../src/uptime-retention.js";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterAll(async () => {
  await closeDatabase();
});

describeDatabase("uptime retention", () => {
  it("purges old raw checks, sent alerts and closed incidents in batches", async () => {
    const { db } = getDatabase();
    const organizationId = randomUUID();
    const siteId = randomUUID();
    const monitorId = randomUUID();
    const channelId = randomUUID();
    await db.insert(organizations).values({
      id: organizationId,
      name: "Retention test",
    });
    await db.insert(sites).values({
      id: siteId,
      organizationId,
      name: "Retention site",
      canonicalUrl: "https://retention.example/",
      status: "active",
      verifiedAt: new Date(),
    });
    await db.insert(uptimeMonitors).values({
      id: monitorId,
      organizationId,
      siteId,
    });
    await db.insert(notificationChannels).values({
      id: channelId,
      organizationId,
      kind: "email",
      name: "Retention",
    });
    const old = new Date("2020-01-01T00:00:00.000Z");
    await db.insert(uptimeChecks).values({
      organizationId,
      siteId,
      monitorId,
      url: "https://retention.example/",
      scheduledFor: old,
      ok: true,
      checkedAt: old,
    });
    await db.insert(uptimeIncidents).values({
      organizationId,
      siteId,
      monitorId,
      status: "closed",
      openedAt: old,
      closedAt: old,
    });
    await db.insert(alertDeliveries).values({
      organizationId,
      siteId,
      channelId,
      eventKind: "test",
      dedupeKey: "old-test",
      status: "sent",
      createdAt: old,
      updatedAt: old,
    });

    try {
      const result = await purgeExpiredUptimeHistory(
        new Date("2026-12-31T00:00:00.000Z"),
        5000,
      );
      expect(result.rawDeleted).toBeGreaterThanOrEqual(1);
      expect(result.deliveriesDeleted).toBeGreaterThanOrEqual(1);
      expect(result.incidentsDeleted).toBeGreaterThanOrEqual(1);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
    }
  });

  it("keeps incident-open deliveries while the incident is still open", async () => {
    const { db } = getDatabase();
    const organizationId = randomUUID();
    const siteId = randomUUID();
    const monitorId = randomUUID();
    const channelId = randomUUID();
    await db.insert(organizations).values({
      id: organizationId,
      name: "Open incident retention",
    });
    await db.insert(sites).values({
      id: siteId,
      organizationId,
      name: "Open site",
      canonicalUrl: "https://open.example/",
      status: "active",
      verifiedAt: new Date(),
    });
    await db.insert(uptimeMonitors).values({
      id: monitorId,
      organizationId,
      siteId,
    });
    await db.insert(notificationChannels).values({
      id: channelId,
      organizationId,
      kind: "email",
      name: "Open",
    });
    const incidentId = randomUUID();
    await db.insert(uptimeIncidents).values({
      id: incidentId,
      organizationId,
      siteId,
      monitorId,
      status: "open",
      openedAt: new Date("2020-01-01T00:00:00.000Z"),
    });
    await db.insert(alertDeliveries).values({
      organizationId,
      siteId,
      channelId,
      eventKind: "incident-open",
      dedupeKey: `incident-open:${incidentId}`,
      status: "sent",
      createdAt: new Date("2020-01-01T00:00:00.000Z"),
      updatedAt: new Date("2020-01-01T00:00:00.000Z"),
    });
    try {
      await purgeExpiredUptimeHistory(new Date("2026-12-31T00:00:00.000Z"));
      const remaining = await db
        .select({ id: alertDeliveries.id })
        .from(alertDeliveries)
        .where(eq(alertDeliveries.channelId, channelId));
      expect(remaining).toHaveLength(1);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
    }
  });
});
