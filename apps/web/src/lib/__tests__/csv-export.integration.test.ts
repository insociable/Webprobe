import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  findings,
  memberships,
  organizations,
  scans,
  sites,
  users,
} from "@agency-saas/db";
import { db } from "../database";
import {
  exportOrganizationSitesCsv,
  exportScanFindingsCsv,
} from "../csv-export";
import { OrganizationAccessError } from "../organization-site-service";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

describeDatabase("CSV export tenant isolation", () => {
  it("exports only the current organization and sanitizes formula cells", async () => {
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const outsiderId = randomUUID();
    const organizationId = randomUUID();
    const otherOrganizationId = randomUUID();
    const siteId = randomUUID();
    const otherSiteId = randomUUID();
    const scanId = randomUUID();

    await db.insert(users).values([
      {
        id: ownerId,
        email: `csv-owner-${ownerId}@example.invalid`,
        displayName: "Owner",
      },
      {
        id: memberId,
        email: `csv-member-${memberId}@example.invalid`,
        displayName: "Member",
      },
      {
        id: outsiderId,
        email: `csv-out-${outsiderId}@example.invalid`,
        displayName: "Outsider",
      },
    ]);
    await db.insert(organizations).values([
      { id: organizationId, name: "CSV Org" },
      { id: otherOrganizationId, name: "Other CSV Org" },
    ]);
    await db.insert(memberships).values([
      { organizationId, userId: ownerId, role: "owner" },
      { organizationId, userId: memberId, role: "member" },
      {
        organizationId: otherOrganizationId,
        userId: outsiderId,
        role: "owner",
      },
    ]);
    await db.insert(sites).values([
      {
        id: siteId,
        organizationId,
        name: '=HYPERLINK("https://evil.test")',
        canonicalUrl: "https://csv.example/",
        status: "active",
        verifiedAt: new Date(),
      },
      {
        id: otherSiteId,
        organizationId: otherOrganizationId,
        name: "Secret site",
        canonicalUrl: "https://secret.example/",
        status: "active",
        verifiedAt: new Date(),
      },
    ]);
    await db.insert(scans).values({
      id: scanId,
      organizationId,
      siteId,
      status: "completed",
      trigger: "manual",
      scanMode: "verified_monitoring",
      completedAt: new Date(),
    });
    await db.insert(findings).values({
      organizationId,
      scanId,
      category: "security-header",
      severity: "high",
      code: "security-header.csp.missing",
      title: "+cmd|'/c calc'!A0",
      pageUrl: "https://csv.example/",
      fingerprint: "d".repeat(64),
    });

    const sitesCsv = await exportOrganizationSitesCsv({
      userId: ownerId,
      organizationId,
      separator: ";",
    });
    expect(sitesCsv.body.startsWith("\uFEFF")).toBe(true);
    expect(sitesCsv.body).toContain("Organisation;Nom;URL;Statut");
    expect(sitesCsv.body).toContain("'=HYPERLINK");
    expect(sitesCsv.body).not.toContain("Secret site");

    const memberSitesCsv = await exportOrganizationSitesCsv({
      userId: memberId,
      organizationId,
      separator: ";",
    });
    expect(memberSitesCsv.body).toContain("csv.example");
    expect(memberSitesCsv.body).not.toContain("Secret site");
    expect(memberSitesCsv.body).not.toContain("secret.example");
    expect(memberSitesCsv.body).not.toContain("Other CSV Org");

    await expect(
      exportOrganizationSitesCsv({
        userId: memberId,
        organizationId: otherOrganizationId,
        separator: ";",
      }),
    ).rejects.toBeInstanceOf(OrganizationAccessError);

    await expect(
      exportOrganizationSitesCsv({
        userId: outsiderId,
        organizationId,
        separator: ";",
      }),
    ).rejects.toBeInstanceOf(OrganizationAccessError);

    const findingsCsv = await exportScanFindingsCsv({
      userId: ownerId,
      organizationId,
      siteId,
      scanId,
      separator: ";",
    });
    expect(findingsCsv.body).toContain("'+cmd");
    expect(findingsCsv.body).toContain("Gravité");

    const memberFindingsCsv = await exportScanFindingsCsv({
      userId: memberId,
      organizationId,
      siteId,
      scanId,
      separator: ";",
    });
    expect(memberFindingsCsv.body).toContain("Gravité");
    expect(memberFindingsCsv.body).not.toContain("Secret site");
    expect(memberFindingsCsv.body).not.toContain("secret.example");

    await expect(
      exportScanFindingsCsv({
        userId: memberId,
        organizationId: otherOrganizationId,
        siteId: otherSiteId,
        scanId,
        separator: ";",
      }),
    ).rejects.toBeInstanceOf(OrganizationAccessError);

    await expect(
      exportScanFindingsCsv({
        userId: outsiderId,
        organizationId,
        siteId,
        scanId,
        separator: ";",
      }),
    ).rejects.toBeInstanceOf(OrganizationAccessError);
  });
});
