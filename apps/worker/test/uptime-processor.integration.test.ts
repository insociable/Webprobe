import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  organizations,
  sites,
  uptimeChecks,
  uptimeIncidents,
  uptimeMonitors,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import { processUptimeJob } from "../src/uptime-processor.js";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterAll(async () => {
  await closeDatabase();
});

async function fixture(options?: { verified?: boolean }) {
  const { db } = getDatabase();
  const organizationId = randomUUID();
  const siteId = randomUUID();
  const monitorId = randomUUID();
  await db.insert(organizations).values({
    id: organizationId,
    name: "Processor test",
  });
  await db.insert(sites).values({
    id: siteId,
    organizationId,
    name: "Processor site",
    canonicalUrl: "https://processor.example/",
    status: "active",
    verifiedAt: new Date(),
    ownershipTokenHash: "a".repeat(64),
    ownershipRecordName: "_agency-monitor.processor.example",
    ownershipOrigin: "https://processor.example",
    ownershipGeneration: randomUUID(),
    ownershipVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipRevalidatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipExpiresAt: new Date(Date.now() + 365 * 86400000),
    ownershipInvalidatedAt: options?.verified === false ? new Date() : null,
  });
  await db.insert(uptimeMonitors).values({
    id: monitorId,
    organizationId,
    siteId,
    enabled: true,
    intervalMinutes: 5,
    nextCheckAt: new Date(),
  });
  return { organizationId, siteId, monitorId };
}

describeDatabase("uptime processor", () => {
  it("opens then closes an incident across consecutive checks", async () => {
    const { db } = getDatabase();
    const row = await fixture();
    const fail = async () => ({
      ok: false as const,
      statusCode: 503,
      durationMs: 12,
      tlsDaysRemaining: 40,
      finalUrl: "https://processor.example/",
      errorKind: "http" as const,
      errorCode: "HTTP_503",
    });
    const ok = async () => ({
      ok: true as const,
      statusCode: 200,
      durationMs: 10,
      tlsDaysRemaining: 40,
      finalUrl: "https://processor.example/",
    });
    try {
      await processUptimeJob(
        {
          monitorId: row.monitorId,
          organizationId: row.organizationId,
          siteId: row.siteId,
          scheduledFor: "2026-12-31T12:00:00.000Z",
        },
        new Date("2026-12-31T12:00:00.000Z"),
        { check: fail },
      );
      await processUptimeJob(
        {
          monitorId: row.monitorId,
          organizationId: row.organizationId,
          siteId: row.siteId,
          scheduledFor: "2026-12-31T12:05:00.000Z",
        },
        new Date("2026-12-31T12:05:00.000Z"),
        { check: fail },
      );
      const opened = await db
        .select({ status: uptimeIncidents.status })
        .from(uptimeIncidents)
        .where(eq(uptimeIncidents.siteId, row.siteId));
      expect(opened[0]?.status).toBe("open");

      await processUptimeJob(
        {
          monitorId: row.monitorId,
          organizationId: row.organizationId,
          siteId: row.siteId,
          scheduledFor: "2026-12-31T12:10:00.000Z",
        },
        new Date("2026-12-31T12:10:00.000Z"),
        { check: ok },
      );
      const closed = await db
        .select({ status: uptimeIncidents.status })
        .from(uptimeIncidents)
        .where(eq(uptimeIncidents.siteId, row.siteId));
      expect(closed[0]?.status).toBe("closed");
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, row.organizationId));
    }
  });

  it("skips checks when ownership verification is no longer current", async () => {
    const row = await fixture({ verified: false });
    const { db } = getDatabase();
    try {
      const result = await processUptimeJob(
        {
          monitorId: row.monitorId,
          organizationId: row.organizationId,
          siteId: row.siteId,
          scheduledFor: "2026-12-31T12:00:00.000Z",
        },
        new Date("2026-12-31T12:00:00.000Z"),
        {
          check: async () => ({
            ok: true,
            statusCode: 200,
            durationMs: 1,
            tlsDaysRemaining: 10,
            finalUrl: "https://processor.example/",
          }),
        },
      );
      expect(result.skipped).toBe(true);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, row.organizationId));
    }
  });

  it("records extra URL failures under their own URL", async () => {
    const { db } = getDatabase();
    const row = await fixture();
    await db
      .update(uptimeMonitors)
      .set({ extraUrls: ["https://status.processor.example/"] })
      .where(eq(uptimeMonitors.id, row.monitorId));
    try {
      await processUptimeJob(
        {
          monitorId: row.monitorId,
          organizationId: row.organizationId,
          siteId: row.siteId,
          scheduledFor: "2026-12-31T13:00:00.000Z",
        },
        new Date("2026-12-31T13:00:00.000Z"),
        {
          check: async (url) =>
            url.includes("status.")
              ? {
                  ok: false,
                  statusCode: 503,
                  durationMs: 9,
                  tlsDaysRemaining: 20,
                  finalUrl: url,
                  errorKind: "http",
                  errorCode: "HTTP_503",
                }
              : {
                  ok: true,
                  statusCode: 200,
                  durationMs: 8,
                  tlsDaysRemaining: 20,
                  finalUrl: url,
                },
        },
      );
      const checks = await db
        .select({
          url: uptimeChecks.url,
          ok: uptimeChecks.ok,
        })
        .from(uptimeChecks)
        .where(eq(uptimeChecks.monitorId, row.monitorId));
      expect(
        checks.find((item) => item.url === "https://processor.example/")?.ok,
      ).toBe(true);
      expect(
        checks.find((item) => item.url === "https://status.processor.example/")
          ?.ok,
      ).toBe(false);
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, row.organizationId));
    }
  });
});
