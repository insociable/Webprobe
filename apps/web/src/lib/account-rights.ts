import {
  memberships,
  organizations,
  scans,
  sites,
  users,
} from "@agency-saas/db";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "./database";
import { deleteSiteForOrganization } from "./site-deletion-service";

export class AccountRightsError extends Error {
  constructor(
    message: string,
    readonly code:
      | "confirmation-mismatch"
      | "shared-organization"
      | "scan-active"
      | "user-not-found",
  ) {
    super(message);
    this.name = "AccountRightsError";
  }
}

export async function exportAccountData(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      emailVerified: users.emailVerified,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    throw new AccountRightsError("User not found", "user-not-found");
  }

  const membershipRows = await db
    .select({
      organizationId: organizations.id,
      organizationName: organizations.name,
      role: memberships.role,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.organizationId, organizations.id))
    .where(eq(memberships.userId, userId));

  const organizationIds = membershipRows.map((row) => row.organizationId);
  const siteRows =
    organizationIds.length === 0
      ? []
      : await db
          .select({
            id: sites.id,
            organizationId: sites.organizationId,
            name: sites.name,
            canonicalUrl: sites.canonicalUrl,
            status: sites.status,
            createdAt: sites.createdAt,
          })
          .from(sites)
          .where(inArray(sites.organizationId, organizationIds));

  return {
    exportedAt: new Date().toISOString(),
    user: {
      ...user,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    },
    memberships: membershipRows.map((row) => ({
      ...row,
      joinedAt: row.joinedAt.toISOString(),
    })),
    sites: siteRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function deleteAccountForUser(
  userId: string,
  confirmationEmail: string,
) {
  const [user] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) {
    throw new AccountRightsError("User not found", "user-not-found");
  }

  if (confirmationEmail.trim().toLowerCase() !== user.email) {
    throw new AccountRightsError(
      "Confirmation email does not match",
      "confirmation-mismatch",
    );
  }

  const membershipRows = await db
    .select({
      organizationId: memberships.organizationId,
      role: memberships.role,
    })
    .from(memberships)
    .where(eq(memberships.userId, userId));

  for (const membership of membershipRows) {
    const members = await db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.organizationId, membership.organizationId));

    if (members.length > 1) {
      throw new AccountRightsError(
        "Shared organizations must be left or transferred before deletion",
        "shared-organization",
      );
    }

    const orgSites = await db
      .select({ id: sites.id })
      .from(sites)
      .where(eq(sites.organizationId, membership.organizationId));

    const siteIds = orgSites.map((site) => site.id);
    if (siteIds.length > 0) {
      const [active] = await db
        .select({ id: scans.id })
        .from(scans)
        .where(
          and(
            inArray(scans.siteId, siteIds),
            inArray(scans.status, ["queued", "running"]),
          ),
        )
        .limit(1);
      if (active) {
        throw new AccountRightsError("A scan is still running", "scan-active");
      }
    }

    for (const site of orgSites) {
      await deleteSiteForOrganization(
        userId,
        membership.organizationId,
        site.id,
      );
    }

    await db
      .delete(organizations)
      .where(eq(organizations.id, membership.organizationId));
  }

  await db.delete(users).where(eq(users.id, userId));
}
