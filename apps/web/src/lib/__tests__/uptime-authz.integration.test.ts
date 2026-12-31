import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  memberships,
  organizations,
  sites,
  uptimeChecks,
  uptimeMonitors,
  users,
} from "@agency-saas/db";
import { inArray } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "../database";
import {
  createNotificationChannel,
  enqueueChannelTest,
  listNotificationChannels,
  NotificationChannelError,
} from "../notification-channels";
import { OrganizationAccessError } from "../organization-site-service";
import { getSiteAvailability, updateSiteAvailability } from "../uptime-monitor";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

describeDatabase("uptime and channel authorization", () => {
  it("lets members view availability and denies channel management and cross-org access", async () => {
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const otherOwnerId = randomUUID();
    const organizationId = randomUUID();
    const otherOrganizationId = randomUUID();
    const siteId = randomUUID();
    const userIds = [ownerId, memberId, otherOwnerId];
    const organizationIds = [organizationId, otherOrganizationId];

    try {
      await db.insert(users).values([
        {
          id: ownerId,
          email: `uptime-owner-${ownerId}@example.invalid`,
          displayName: "Owner",
        },
        {
          id: memberId,
          email: `uptime-member-${memberId}@example.invalid`,
          displayName: "Member",
        },
        {
          id: otherOwnerId,
          email: `uptime-other-${otherOwnerId}@example.invalid`,
          displayName: "Other",
        },
      ]);
      await db.insert(organizations).values([
        { id: organizationId, name: "Uptime Org A" },
        { id: otherOrganizationId, name: "Uptime Org B" },
      ]);
      await db.insert(memberships).values([
        { organizationId, userId: ownerId, role: "owner" },
        { organizationId, userId: memberId, role: "member" },
        {
          organizationId: otherOrganizationId,
          userId: otherOwnerId,
          role: "owner",
        },
      ]);
      await db.insert(sites).values({
        id: siteId,
        organizationId,
        name: "Verified",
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

      const visible = await getSiteAvailability(
        memberId,
        organizationId,
        siteId,
      );
      expect(visible?.site.id).toBe(siteId);

      await expect(
        updateSiteAvailability(memberId, organizationId, siteId, {
          enabled: true,
          intervalMinutes: 5,
          extraUrls: [],
        }),
      ).rejects.toBeInstanceOf(OrganizationAccessError);

      await expect(
        getSiteAvailability(otherOwnerId, organizationId, siteId),
      ).rejects.toBeInstanceOf(OrganizationAccessError);

      await expect(
        createNotificationChannel(memberId, organizationId, {
          kind: "email",
          name: "Astreinte",
          emailMemberUserIds: [ownerId],
          alertIncidentOpen: true,
          alertIncidentClose: true,
          alertTlsExpiry: true,
          alertScanScoreDrop: false,
        }),
      ).rejects.toBeInstanceOf(OrganizationAccessError);

      const created = await createNotificationChannel(ownerId, organizationId, {
        kind: "email",
        name: "Astreinte",
        emailMemberUserIds: [ownerId],
        alertIncidentOpen: true,
        alertIncidentClose: true,
        alertTlsExpiry: true,
        alertScanScoreDrop: false,
      });
      expect(created.channel?.id).toBeTruthy();
      await enqueueChannelTest(ownerId, organizationId, created.channel!.id);
      await expect(
        enqueueChannelTest(ownerId, organizationId, created.channel!.id),
      ).rejects.toBeInstanceOf(NotificationChannelError);

      const listed = await listNotificationChannels(memberId, organizationId);
      expect(listed.channels).toHaveLength(1);
      expect(listed.channels[0]).not.toHaveProperty("destinationCiphertext");

      await expect(
        listNotificationChannels(otherOwnerId, organizationId),
      ).rejects.toBeInstanceOf(OrganizationAccessError);

      const monitorId = randomUUID();
      await db.insert(uptimeMonitors).values({
        id: monitorId,
        organizationId,
        siteId,
      });
      const now = Date.now();
      await db.insert(uptimeChecks).values(
        Array.from({ length: 300 }, (_, index) => ({
          organizationId,
          siteId,
          monitorId,
          url: "https://example.com/",
          scheduledFor: new Date(now - index * 60_000),
          ok: true,
          durationMs: 20,
          checkedAt: new Date(now - index * 60_000),
        })),
      );
      await db.insert(uptimeChecks).values({
        organizationId,
        siteId,
        monitorId,
        url: "https://status.example.com/",
        scheduledFor: new Date(now),
        ok: false,
        durationMs: 900,
        checkedAt: new Date(now),
      });
      const availability = await getSiteAvailability(
        ownerId,
        organizationId,
        siteId,
      );
      expect(availability?.uptime24h).toBe(100);
      expect(availability?.sparkline.every((value) => value === 20)).toBe(true);

      vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
      await expect(
        updateSiteAvailability(ownerId, organizationId, siteId, {
          enabled: true,
          intervalMinutes: 5,
          extraUrls: [],
        }),
      ).rejects.toMatchObject({ code: "invalid-interval" });
      vi.unstubAllEnvs();
    } finally {
      await db.delete(users).where(inArray(users.id, userIds));
      await db
        .delete(organizations)
        .where(inArray(organizations.id, organizationIds));
    }
  });
});
