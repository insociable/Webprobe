import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  memberships,
  organizations,
  scans,
  sites,
  users,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { db } from "../database";
import {
  AccountRightsError,
  deleteAccountForUser,
  exportAccountData,
} from "../account-rights";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

describeDatabase("account export and deletion", () => {
  it("exports only the signed-in user scope and deletes a sole-owner account", async () => {
    const userId = randomUUID();
    const otherId = randomUUID();
    const organizationId = randomUUID();
    const otherOrgId = randomUUID();
    const siteId = randomUUID();

    await db.insert(users).values([
      {
        id: userId,
        email: `owner-${userId}@example.invalid`,
        displayName: "Owner",
      },
      {
        id: otherId,
        email: `other-${otherId}@example.invalid`,
        displayName: "Other",
      },
    ]);
    await db.insert(organizations).values([
      { id: organizationId, name: "Org A" },
      { id: otherOrgId, name: "Org B" },
    ]);
    await db.insert(memberships).values([
      { organizationId, userId, role: "owner" },
      { organizationId: otherOrgId, userId: otherId, role: "owner" },
    ]);
    await db.insert(sites).values({
      id: siteId,
      organizationId,
      name: "Site A",
      canonicalUrl: "https://example.com/",
    });

    const exported = await exportAccountData(userId);
    expect(exported.user.email).toBe(`owner-${userId}@example.invalid`);
    expect(exported.sites).toHaveLength(1);
    expect(exported.sites[0]?.id).toBe(siteId);
    expect(exported.scans).toEqual([]);
    expect(exported.schedules).toEqual([]);
    expect(exported.reportShares).toEqual([]);
    expect(JSON.stringify(exported)).not.toContain(otherId);

    await expect(
      deleteAccountForUser(userId, "wrong@example.invalid"),
    ).rejects.toBeInstanceOf(AccountRightsError);

    await deleteAccountForUser(userId, `owner-${userId}@example.invalid`);

    const remainingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId));
    const remainingOther = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, otherId));
    expect(remainingUser).toHaveLength(0);
    expect(remainingOther).toHaveLength(1);

    await db.delete(users).where(eq(users.id, otherId));
    await db.delete(organizations).where(eq(organizations.id, otherOrgId));
  });

  it("refuses deletion of a shared organization and leaves both accounts", async () => {
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const organizationId = randomUUID();
    await db.insert(users).values([
      {
        id: ownerId,
        email: `shared-owner-${ownerId}@example.invalid`,
        displayName: "Owner",
      },
      {
        id: memberId,
        email: `shared-member-${memberId}@example.invalid`,
        displayName: "Member",
      },
    ]);
    await db
      .insert(organizations)
      .values({ id: organizationId, name: "Shared" });
    await db.insert(memberships).values([
      { organizationId, userId: ownerId, role: "owner" },
      { organizationId, userId: memberId, role: "member" },
    ]);

    await expect(
      deleteAccountForUser(ownerId, `shared-owner-${ownerId}@example.invalid`),
    ).rejects.toMatchObject({ code: "shared-organization" });

    const remaining = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, ownerId));
    expect(remaining).toHaveLength(1);

    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, ownerId));
    await db.delete(users).where(eq(users.id, memberId));
  });

  it("refuses deletion while a scan is running and keeps the site", async () => {
    const userId = randomUUID();
    const organizationId = randomUUID();
    const siteId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `scan-${userId}@example.invalid`,
      displayName: "Owner",
    });
    await db.insert(organizations).values({ id: organizationId, name: "Scan" });
    await db
      .insert(memberships)
      .values({ organizationId, userId, role: "owner" });
    await db.insert(sites).values({
      id: siteId,
      organizationId,
      name: "Site",
      canonicalUrl: "https://scan.example/",
    });
    await db.insert(scans).values({
      organizationId,
      siteId,
      trigger: "manual",
      status: "running",
      scanMode: "public_audit",
    });

    await expect(
      deleteAccountForUser(userId, `scan-${userId}@example.invalid`),
    ).rejects.toMatchObject({ code: "scan-active" });

    const remainingSites = await db
      .select({ id: sites.id })
      .from(sites)
      .where(eq(sites.id, siteId));
    expect(remainingSites).toHaveLength(1);

    await db.delete(scans).where(eq(scans.siteId, siteId));
    await db.delete(sites).where(eq(sites.id, siteId));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, userId));
  });
});
