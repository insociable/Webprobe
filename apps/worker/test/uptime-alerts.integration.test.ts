import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  alertDeliveries,
  notificationChannels,
  organizations,
  sites,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import { enqueueAlertDeliveries } from "../src/uptime-alerts.js";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterAll(async () => {
  await closeDatabase();
});

describeDatabase("alert dedupe and cooldown", () => {
  it("does not enqueue the same channel event twice and honours cooldown", async () => {
    const { db } = getDatabase();
    const organizationId = randomUUID();
    const siteId = randomUUID();
    const channelId = randomUUID();
    await db.insert(organizations).values({
      id: organizationId,
      name: "Alert test",
    });
    await db.insert(sites).values({
      id: siteId,
      organizationId,
      name: "Alert site",
      canonicalUrl: "https://example.com/",
      status: "active",
      verifiedAt: new Date(),
    });
    await db.insert(notificationChannels).values({
      id: channelId,
      organizationId,
      kind: "email",
      name: "Astreinte",
      emailMemberUserIds: [],
    });

    try {
      const payload = {
        event: "incident-open" as const,
        occurredAt: new Date().toISOString(),
        organizationId,
        siteId,
        siteName: "Alert site",
        siteUrl: "https://example.com/",
        summary: "Incident",
      };
      const first = await enqueueAlertDeliveries({
        organizationId,
        siteId,
        eventKind: "incident-open",
        dedupeKey: "incident-open:one",
        payload,
      });
      const duplicate = await enqueueAlertDeliveries({
        organizationId,
        siteId,
        eventKind: "incident-open",
        dedupeKey: "incident-open:one",
        payload,
      });
      const secondIncident = await enqueueAlertDeliveries({
        organizationId,
        siteId,
        eventKind: "incident-open",
        dedupeKey: "incident-open:two",
        payload,
      });
      const tlsPayload = { ...payload, event: "tls-expiry" as const };
      const tlsFirst = await enqueueAlertDeliveries({
        organizationId,
        siteId,
        eventKind: "tls-expiry",
        dedupeKey: "tls-expiry:one",
        payload: tlsPayload,
      });
      const tlsCooldown = await enqueueAlertDeliveries({
        organizationId,
        siteId,
        eventKind: "tls-expiry",
        dedupeKey: "tls-expiry:two",
        payload: tlsPayload,
      });
      expect(first).toBe(1);
      expect(duplicate).toBe(0);
      expect(secondIncident).toBe(1);
      expect(tlsFirst).toBe(1);
      expect(tlsCooldown).toBe(0);

      const rows = await db
        .select({ id: alertDeliveries.id })
        .from(alertDeliveries)
        .where(eq(alertDeliveries.channelId, channelId));
      expect(rows.length).toBeGreaterThanOrEqual(2);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
    }
  });
});
