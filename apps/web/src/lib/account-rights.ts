import {
  authSessions,
  authVerifications,
  findings,
  memberships,
  organizationBilling,
  organizations,
  reportShares,
  scanSchedules,
  scans,
  siteAlertThresholds,
  sites,
  stripeCustomerCleanupTasks,
  users,
} from "@agency-saas/db";
import { eq, inArray } from "drizzle-orm";
import { recordAccountRightsAudit } from "./account-rights-audit";
import { authVerificationIdentifiersForEmail } from "./auth-verification-ids";
import { db } from "./database";
import {
  isProtectedOwnerAccount,
  logMissingHostedOwnerIdentity,
} from "./owner-account-guard";
import { deleteSiteRows, SiteDeletionError } from "./site-deletion-service";
import { processStripeCustomerCleanup } from "./stripe-customer-cleanup";

export class AccountRightsError extends Error {
  constructor(
    message: string,
    readonly code:
      | "confirmation-mismatch"
      | "shared-organization"
      | "scan-active"
      | "user-not-found"
      | "otp-required"
      | "owner-protected"
      | "not-organization-owner",
  ) {
    super(message);
    this.name = "AccountRightsError";
  }
}

export async function exportAccountData(userId: string) {
  try {
    const payload = await loadAccountExport(userId);
    await recordAccountRightsAudit({
      eventType: "export",
      userId,
      result: "success",
    });
    return payload;
  } catch (error) {
    await recordAccountRightsAudit({
      eventType: "export",
      userId,
      result:
        error instanceof AccountRightsError && error.code === "user-not-found"
          ? "failed"
          : "failed",
    });
    throw error;
  }
}

async function loadAccountExport(userId: string) {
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
      membershipId: memberships.id,
      organizationId: organizations.id,
      organizationName: organizations.name,
      role: memberships.role,
      scanAlertEnabled: memberships.scanAlertEnabled,
      scanAlertMinimumSeverity: memberships.scanAlertMinimumSeverity,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.organizationId, organizations.id))
    .where(eq(memberships.userId, userId));

  const organizationIds = membershipRows.map((row) => row.organizationId);
  const membershipIds = membershipRows.map((row) => row.membershipId);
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
            summary: scans.summary,
            queuedAt: scans.queuedAt,
            completedAt: scans.completedAt,
          })
          .from(scans)
          .where(inArray(scans.siteId, siteIds));
  const scanIds = scanRows.map((row) => row.id);
  const findingRows =
    scanIds.length === 0
      ? []
      : await db
          .select({
            id: findings.id,
            scanId: findings.scanId,
            category: findings.category,
            severity: findings.severity,
            code: findings.code,
            title: findings.title,
            pageUrl: findings.pageUrl,
            createdAt: findings.createdAt,
          })
          .from(findings)
          .where(inArray(findings.scanId, scanIds));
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
  const thresholdRows =
    membershipIds.length === 0
      ? []
      : await db
          .select({
            membershipId: siteAlertThresholds.membershipId,
            siteId: siteAlertThresholds.siteId,
            minimumSeverity: siteAlertThresholds.minimumSeverity,
          })
          .from(siteAlertThresholds)
          .where(inArray(siteAlertThresholds.membershipId, membershipIds));

  return {
    exportedAt: new Date().toISOString(),
    user: {
      ...user,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    },
    memberships: membershipRows.map((row) => ({
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      role: row.role,
      scanAlertEnabled: row.scanAlertEnabled,
      scanAlertMinimumSeverity: row.scanAlertMinimumSeverity,
      joinedAt: row.joinedAt.toISOString(),
    })),
    sites: siteRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    scans: scanRows.map((row) => ({
      id: row.id,
      siteId: row.siteId,
      status: row.status,
      scanMode: row.scanMode,
      summary: row.summary,
      queuedAt: row.queuedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    })),
    findings: findingRows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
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
    alertThresholds: thresholdRows,
  };
}

async function purgeStripeCustomers(customerIds: readonly string[]) {
  for (const customerId of customerIds) {
    await processStripeCustomerCleanup(customerId);
  }
}

export async function deleteAccountForUser(
  userId: string,
  confirmationEmail: string,
) {
  logMissingHostedOwnerIdentity();

  try {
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

      if (
        isProtectedOwnerAccount(
          userId,
          membershipRows.map((row) => row.organizationId),
        )
      ) {
        throw new AccountRightsError(
          "The service owner account cannot be deleted",
          "owner-protected",
        );
      }

      const billingCustomers: string[] = [];

      for (const membership of membershipRows) {
        if (membership.role !== "owner") {
          throw new AccountRightsError(
            "Only the organization owner can delete the organization with the account",
            "not-organization-owner",
          );
        }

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
        if (billing) {
          billingCustomers.push(billing.customerId);
          await tx
            .insert(stripeCustomerCleanupTasks)
            .values({ customerId: billing.customerId })
            .onConflictDoNothing();
        }

        await tx
          .delete(organizations)
          .where(eq(organizations.id, membership.organizationId));
      }

      await tx
        .delete(authVerifications)
        .where(
          inArray(
            authVerifications.identifier,
            authVerificationIdentifiersForEmail(user.email, userId),
          ),
        );
      await tx.delete(authSessions).where(eq(authSessions.userId, userId));
      await tx.delete(users).where(eq(users.id, userId));
      return billingCustomers;
    });

    await purgeStripeCustomers(customerIds);
    await recordAccountRightsAudit({
      eventType: "deletion",
      userId,
      result: "success",
    });
  } catch (error) {
    const refused =
      error instanceof AccountRightsError &&
      error.code !== "user-not-found" &&
      error.code !== "otp-required";
    await recordAccountRightsAudit({
      eventType: "deletion",
      userId,
      result: refused ? "refused" : "failed",
    });
    throw error;
  }
}
