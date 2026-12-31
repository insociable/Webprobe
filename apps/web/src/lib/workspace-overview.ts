import { redirect } from "next/navigation";
import { requireCurrentSession } from "./current-session";
import { getUserMemberships } from "./membership-context";
import { getOrganizationOverview } from "./organization-overview";
import { canManageOrganization } from "./organization-permissions";
import { getOrganizationVulnerabilitySummary } from "./vulnerability-intelligence";
import { listDownSitesForOrganizations } from "./uptime-monitor";

export async function getWorkspaceOverview(
  options: { organization?: string; includeVulnerabilities?: boolean } = {},
) {
  const session = await requireCurrentSession();
  const memberships = await getUserMemberships(session.user.id);

  if (memberships.length === 0) {
    redirect("/onboarding");
  }

  const [overviews, vulnerabilitySummaries] = await Promise.all([
    Promise.all(
      memberships.map((membership) =>
        getOrganizationOverview(session.user.id, membership.organizationId),
      ),
    ),
    options.includeVulnerabilities === false
      ? []
      : Promise.all(
          memberships.map((membership) =>
            getOrganizationVulnerabilitySummary(
              session.user.id,
              membership.organizationId,
            ),
          ),
        ),
  ]);
  const downSites = await listDownSitesForOrganizations(
    memberships.map((membership) => membership.organizationId),
  );
  const downSiteIds = new Set(downSites.map((row) => row.siteId));
  const sites = memberships.flatMap((membership, index) =>
    overviews[index]!.sites.map((site) => ({
      ...site,
      organizationId: membership.organizationId,
      organizationName: overviews[index]!.access.organizationName,
      canManage: canManageOrganization(overviews[index]!.access.role),
      availabilityDown: downSiteIds.has(site.id),
    })),
  );
  const manageableMembership = memberships.find(
    (membership) =>
      membership.role !== "member" &&
      (!options.organization ||
        membership.organizationId === options.organization),
  );
  const createSiteHref = manageableMembership
    ? `/organizations/${manageableMembership.organizationId}/sites/new`
    : null;

  return {
    user: session.user,
    organizations: memberships.map(
      (m) => [m.organizationId, m.organizationName] as const,
    ),
    sites,
    createSiteHref,
    scansInProgress: sites.filter(
      (site) =>
        site.latestScan?.status === "queued" ||
        site.latestScan?.status === "running",
    ).length,
    downSites: sites.filter((site) => site.availabilityDown).length,
    majorFindings: sites.reduce(
      (total, site) =>
        total +
        (site.latestScan?.highCount ?? 0) +
        (site.latestScan?.criticalCount ?? 0),
      0,
    ),
    vulnerabilitySummary: vulnerabilitySummaries.reduce(
      (summary, item) => ({
        technologies: summary.technologies + item.technologies,
        confirmed: summary.confirmed + item.confirmed,
        potential: summary.potential + item.potential,
        kev: summary.kev + item.kev,
        reviewed: summary.reviewed + item.reviewed,
        excluded: summary.excluded + item.excluded,
        versionChecks: summary.versionChecks + item.versionChecks,
      }),
      {
        technologies: 0,
        confirmed: 0,
        potential: 0,
        kev: 0,
        reviewed: 0,
        excluded: 0,
        versionChecks: 0,
      },
    ),
  };
}
