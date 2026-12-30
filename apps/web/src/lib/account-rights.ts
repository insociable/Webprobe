import {
  authSessions,
  memberships,
  organizationBilling,
  organizations,
  reportShares,
  scanSchedules,
  scans,
  sites,
  users,
} from "@agency-saas/db";
import { and, eq, inArray } from "drizzle-orm";
import { billingConfig } from "./billing-config";
import { stripeClient } from "./billing";
import { db } from "./database";
import { deleteSiteRows, SiteDeletionError } from "./site-deletion-service";

export class AccountRightsError extends Error {
  constructor(
    message: string,
    readonly code:
      | "confirmation-mismatch"
      | "shared-organization"
      | "scan-active"
      | "user-not-found"
      | "otp-required",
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

  const siteIds = siteRows.map((row) => row.id);
  const scanRows =
    siteIds.length === 0
      ? []
      : await db
          .select({
            id: scans.id,
            siteId: scans.siteId,
            status: scans.status,
            scanMode: scans.scanMode,
            queuedAt: scans.queuedAt,
            completedAt: scans.completedAt,
          })
          .from(scans)
          .where(inArray(scans.siteId, siteIds));
  const scheduleRows =
    siteIds.length === 0
      ? []
      : await db
          .select({
            id: scanSchedules.id,
            siteId: scanSchedules.siteId,
            enabled: scanSchedules.enabled,
          })
          .from(scanSchedules)
          .where(inArray(scanSchedules.siteId, siteIds));
  const shareRows =
    siteIds.length === 0
      ? []
      : await db
          .select({
            id: reportShares.id,
            siteId: reportShares.siteId,
            scanId: reportShares.scanId,
            expiresAt: reportShares.expiresAt,
            revokedAt: reportShares.revokedAt,
          })
          .from(reportShares)
          .where(inArray(reportShares.siteId, siteIds));
  const billingRows =
    organizationIds.length === 0
      ? []
      : await db
          .select({
            organizationId: organizationBilling.organizationId,
            proUntil: organizationBilling.proUntil,
            cancelAtPeriodEnd: organizationBilling.cancelAtPeriodEnd,
          })
          .from(organizationBilling)
          .where(inArray(organizationBilling.organizationId, organizationIds));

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
    scans: scanRows.map((row) => ({
      ...row,
      queuedAt: row.queuedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    })),
    schedules: scheduleRows,
    reportShares: shareRows.map((row) => ({
      ...row,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
    })),
    billing: billingRows.map((row) => ({
      organizationId: row.organizationId,
      proUntil: row.proUntil?.toISOString() ?? null,
      cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    })),
  };
}

async function purgeStripeCustomers(customerIds: readonly string[]) {
  const config = billingConfig();
  if (!config || customerIds.length === 0) return;

  const stripe = stripeClient(config);
  for (const customerId of customerIds) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const subscriptions = await stripe.subscriptions.list({
          customer: customerId,
          status: "all",
          limit: 20,
        });
        for (const subscription of subscriptions.data) {
          if (subscription.status !== "canceled") {
            await stripe.subscriptions.cancel(subscription.id);
          }
        }
        await stripe.customers.del(customerId);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        const code =
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "";
        if (code === "resource_missing") {
          lastError = null;
          break;
        }
      }
    }
    if (lastError) {
      console.error("Stripe customer cleanup failed");
    }
  }
}

export async function deleteAccountForUser(
  userId: string,
  confirmationEmail: string,
) {
  const customerIds = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .for("update")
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

    const membershipRows = await tx
      .select({
        organizationId: memberships.organizationId,
        role: memberships.role,
      })
      .from(memberships)
      .where(eq(memberships.userId, userId))
      .for("update");

    const billingCustomers: string[] = [];

    for (const membership of membershipRows) {
      const members = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.organizationId, membership.organizationId))
        .for("update");

      if (members.length > 1) {
        throw new AccountRightsError(
          "Shared organizations must be left or transferred before deletion",
          "shared-organization",
        );
      }

      const orgSites = await tx
        .select({ id: sites.id })
        .from(sites)
        .where(eq(sites.organizationId, membership.organizationId))
        .for("update");

      try {
        for (const site of orgSites) {
          await deleteSiteRows(tx, membership.organizationId, site.id);
        }
      } catch (error) {
        if (
          error instanceof SiteDeletionError &&
          error.code === "scan-active"
        ) {
          throw new AccountRightsError(
            "A scan is still running",
            "scan-active",
          );
        }
        throw error;
      }

      const [billing] = await tx
        .select({ customerId: organizationBilling.customerId })
        .from(organizationBilling)
        .where(
          eq(organizationBilling.organizationId, membership.organizationId),
        )
        .limit(1);
      if (billing) billingCustomers.push(billing.customerId);

      await tx
        .delete(organizations)
        .where(eq(organizations.id, membership.organizationId));
    }

    await tx.delete(authSessions).where(eq(authSessions.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
    return billingCustomers;
  });

  await purgeStripeCustomers(customerIds);
}
