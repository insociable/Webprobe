import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accountRightsAudit,
  authVerifications,
  findings,
  memberships,
  organizationBilling,
  organizations,
  reportShares,
  scans,
  sites,
  stripeCustomerCleanupTasks,
  users,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { db } from "../database";
import { hashAccountRightsUserId } from "../account-rights-audit";
import {
  AccountRightsError,
  deleteAccountForUser,
  exportAccountData,
} from "../account-rights";
import { hashAuthVerificationIdentifier } from "../auth-verification-ids";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterEach(() => {
  vi.unstubAllEnvs();
});

describeDatabase("account export and deletion", () => {
  it("exports only the signed-in user scope and deletes a sole-owner account", async () => {
    const userId = randomUUID();
    const otherId = randomUUID();
    const organizationId = randomUUID();
    const otherOrgId = randomUUID();
    const siteId = randomUUID();
    const scanId = randomUUID();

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
    await db.insert(scans).values({
      id: scanId,
      organizationId,
      siteId,
      trigger: "manual",
      status: "completed",
      scanMode: "public_audit",
      completedAt: new Date(),
    });
    await db.insert(findings).values({
      organizationId,
      scanId,
      category: "seo",
      severity: "medium",
      code: "title.missing",
      title: "Titre manquant",
      pageUrl: "https://example.com/",
      fingerprint: "a".repeat(64),
    });
    await db.insert(reportShares).values({
      organizationId,
      siteId,
      scanId,
      createdByUserId: userId,
      tokenHash: "b".repeat(64),
      tokenCiphertext: "cipher-not-exported",
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const exported = await exportAccountData(userId);
    expect(exported.user.email).toBe(`owner-${userId}@example.invalid`);
    expect(exported.sites).toHaveLength(1);
    expect(exported.sites[0]?.id).toBe(siteId);
    expect(exported.findings).toHaveLength(1);
    expect(exported.findings[0]?.title).toBe("Titre manquant");
    expect(exported.scans[0]?.summary).toEqual({});
    expect(JSON.stringify(exported)).not.toContain(otherId);
    expect(JSON.stringify(exported)).not.toContain("b".repeat(64));
    expect(JSON.stringify(exported)).not.toContain("cipher-not-exported");
    expect(exported.reportShares[0]).not.toHaveProperty("tokenHash");

    const exportAudit = await db
      .select({ result: accountRightsAudit.result })
      .from(accountRightsAudit)
      .where(
        eq(accountRightsAudit.userIdHash, hashAccountRightsUserId(userId)),
      );
    expect(exportAudit.some((row) => row.result === "success")).toBe(true);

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

    const deletionAudit = await db
      .select({ result: accountRightsAudit.result })
      .from(accountRightsAudit)
      .where(
        eq(accountRightsAudit.userIdHash, hashAccountRightsUserId(userId)),
      );
    expect(deletionAudit.some((row) => row.result === "success")).toBe(true);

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

  it("refuses deletion of the owner user and of a member of the owner organization", async () => {
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const organizationId = randomUUID();
    vi.stubEnv("WEBPROBE_OWNER_USER_ID", ownerId);
    vi.stubEnv("WEBPROBE_OWNER_ORGANIZATION_ID", organizationId);

    await db.insert(users).values([
      {
        id: ownerId,
        email: `protected-owner-${ownerId}@example.invalid`,
        displayName: "Owner",
      },
      {
        id: memberId,
        email: `protected-member-${memberId}@example.invalid`,
        displayName: "Member",
      },
    ]);
    await db
      .insert(organizations)
      .values({ id: organizationId, name: "Owner org" });
    await db.insert(memberships).values([
      { organizationId, userId: ownerId, role: "owner" },
      { organizationId, userId: memberId, role: "member" },
    ]);

    await expect(
      deleteAccountForUser(
        ownerId,
        `protected-owner-${ownerId}@example.invalid`,
      ),
    ).rejects.toMatchObject({ code: "owner-protected" });
    await expect(
      deleteAccountForUser(
        memberId,
        `protected-member-${memberId}@example.invalid`,
      ),
    ).rejects.toMatchObject({ code: "owner-protected" });

    const exported = await exportAccountData(ownerId);
    expect(exported.user.id).toBe(ownerId);

    const remainingOwner = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, ownerId));
    expect(remainingOwner).toHaveLength(1);

    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, ownerId));
    await db.delete(users).where(eq(users.id, memberId));
  });

  it("refuses deletion when the sole member is not the organization owner", async () => {
    const userId = randomUUID();
    const organizationId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `member-only-${userId}@example.invalid`,
      displayName: "Member",
    });
    await db
      .insert(organizations)
      .values({ id: organizationId, name: "Member org" });
    await db
      .insert(memberships)
      .values({ organizationId, userId, role: "member" });

    await expect(
      deleteAccountForUser(userId, `member-only-${userId}@example.invalid`),
    ).rejects.toMatchObject({ code: "not-organization-owner" });

    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, userId));
  });

  it("deletes leftover verification rows and queues Stripe cleanup", async () => {
    const userId = randomUUID();
    const organizationId = randomUUID();
    const email = `cleanup-${userId}@example.invalid`;
    const customerId = `cus_${userId.replaceAll("-", "").slice(0, 14)}`;
    await db.insert(users).values({
      id: userId,
      email,
      displayName: "Owner",
    });
    await db.insert(organizations).values({ id: organizationId, name: "Bill" });
    await db
      .insert(memberships)
      .values({ organizationId, userId, role: "owner" });
    await db.insert(organizationBilling).values({
      organizationId,
      customerId,
    });
    await db.insert(authVerifications).values({
      identifier: hashAuthVerificationIdentifier(`sign-in-otp-${email}`),
      value: "hashed:0",
      expiresAt: new Date(Date.now() + 60_000),
    });

    await deleteAccountForUser(userId, email);

    const leftover = await db
      .select({ id: authVerifications.id })
      .from(authVerifications)
      .where(
        eq(
          authVerifications.identifier,
          hashAuthVerificationIdentifier(`sign-in-otp-${email}`),
        ),
      );
    expect(leftover).toHaveLength(0);

    const queued = await db
      .select({ customerId: stripeCustomerCleanupTasks.customerId })
      .from(stripeCustomerCleanupTasks)
      .where(eq(stripeCustomerCleanupTasks.customerId, customerId));
    expect(queued).toHaveLength(1);

    await db
      .delete(stripeCustomerCleanupTasks)
      .where(eq(stripeCustomerCleanupTasks.customerId, customerId));
  });
});
