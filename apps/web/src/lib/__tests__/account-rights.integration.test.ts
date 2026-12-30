import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { memberships, organizations, sites, users } from "@agency-saas/db";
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
});
