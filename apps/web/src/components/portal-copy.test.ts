import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("portal navigation copy", () => {
  it("uses plain labels and keeps the site routes", () => {
    const shell = readFileSync(
      new URL("./product-shell.tsx", import.meta.url),
      "utf8",
    );
    const sites = readFileSync(
      new URL("../app/sites/page.tsx", import.meta.url),
      "utf8",
    );
    const addSite = readFileSync(
      new URL(
        "../app/organizations/[organizationId]/sites/new/page.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    expect(shell).toContain('href: "/sites"');
    expect(shell).toContain("Mes sites");
    expect(shell).toContain("Retour au site");
    expect(shell).toContain("<SignOutButton");
    expect(shell).not.toContain("Sites / Monitoring");
    expect(shell).not.toContain("Quitter");
    expect(sites).toContain("Problèmes relevés");
    expect(addSite).toContain("Ajoutez l’adresse de votre site");
    expect(addSite).toContain("n’est pas une certification");
  });
});
