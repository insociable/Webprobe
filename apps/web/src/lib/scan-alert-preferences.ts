import { planFor, siteAlertThresholds, sites } from "@agency-saas/db";
import {
  ScanAlertPreferenceInputSchema,
  type ScanAlertPreferenceInput,
} from "@agency-saas/contracts";
import { memberships } from "@agency-saas/db";
import { and, eq } from "drizzle-orm";
import { db } from "./database";
import {
  OrganizationAccessError,
  canManageOrganization,
  requireOrganizationAccess,
} from "./organization-site-service";

export async function setScanAlertPreferences(
  userId: string,
  organizationId: string,
  input: ScanAlertPreferenceInput,
  siteId?: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);

  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can configure scan alerts",
    );
  }

  const data = ScanAlertPreferenceInputSchema.parse(input);
  return db.transaction(async (tx) => {
    const plan = await planFor(tx, organizationId);
    if (plan === "pro" || plan === "owner") {
      if (!siteId) throw new OrganizationAccessError();
      const [site] = await tx
        .select({ id: sites.id })
        .from(sites)
        .where(
          and(eq(sites.organizationId, organizationId), eq(sites.id, siteId)),
        );
      if (!site) throw new OrganizationAccessError();
      await tx
        .insert(siteAlertThresholds)
        .values({
          membershipId: access.membershipId,
          siteId,
          minimumSeverity: data.minimumSeverity,
        })
        .onConflictDoUpdate({
          target: [
            siteAlertThresholds.membershipId,
            siteAlertThresholds.siteId,
          ],
          set: { minimumSeverity: data.minimumSeverity },
        });
    }
    const [updated] = await tx
      .update(memberships)
      .set({
        scanAlertEnabled: data.enabled,
        ...(plan === "community"
          ? { scanAlertMinimumSeverity: data.minimumSeverity }
          : {}),
      })
      .where(
        and(
          eq(memberships.id, access.membershipId),
          eq(memberships.userId, userId),
          eq(memberships.organizationId, organizationId),
        ),
      )
      .returning({
        enabled: memberships.scanAlertEnabled,
        minimumSeverity: memberships.scanAlertMinimumSeverity,
      });

    if (!updated) {
      throw new OrganizationAccessError();
    }

    return {
      ...updated,
      minimumSeverity:
        plan === "community"
          ? updated.minimumSeverity
          : plan === "free"
            ? "medium"
            : data.minimumSeverity,
    };
  });
}
