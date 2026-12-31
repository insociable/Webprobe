import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MentionsLegalesPage from "../app/mentions-legales/page";
import ConfidentialitePage from "../app/confidentialite/page";
import CguPage from "../app/cgu/page";

describe("legal pages", () => {
  it("marks unknown publisher identity instead of inventing it", () => {
    const html = renderToStaticMarkup(createElement(MentionsLegalesPage));
    expect(html).toContain("Mentions légales");
    expect(html).toContain("[À COMPLÉTER]");
    expect(html).toContain("SIRET");
    expect(html).not.toMatch(/\b\d{14}\b/);
  });

  it("describes account data and public audits", () => {
    const html = renderToStaticMarkup(createElement(ConfidentialitePage));
    expect(html).toContain("Politique de confidentialité");
    expect(html).toContain("adresse e-mail");
    expect(html).toContain("audit public");
    expect(html).toContain("[À COMPLÉTER]");
    expect(html).toContain("hébergées en France");
    expect(html).not.toContain("Sauvegardes chiffrées");
    expect(html).not.toContain("14 jours");
  });

  it("states the passive scan limits and the validated Pro price", () => {
    const html = renderToStaticMarkup(createElement(CguPage));
    expect(html).toContain("Conditions générales");
    expect(html).toContain("preuve DNS");
    expect(html).toContain("30 € TTC");
    expect(html).toContain("14 jours");
    expect(html).toContain("[À COMPLÉTER]");
    expect(html).toContain("médiateur de la consommation");
    expect(html).toContain("consommateur");
  });

  it("keeps remaining legal placeholders explicit", () => {
    const pages = [
      renderToStaticMarkup(createElement(MentionsLegalesPage)),
      renderToStaticMarkup(createElement(ConfidentialitePage)),
      renderToStaticMarkup(createElement(CguPage)),
    ].join("\n");
    expect(pages).toContain("[À COMPLÉTER] nom ou raison sociale");
    expect(pages).toContain("[À COMPLÉTER] médiateur de la consommation");
    expect(pages).toContain(
      "[À COMPLÉTER] garanties de transfert hors Union européenne",
    );
  });
});

describe("public legal links", () => {
  it("shows legal links without requiring the about disclosure", () => {
    const home = readFileSync(
      new URL("../app/page.tsx", import.meta.url),
      "utf8",
    );
    const signIn = readFileSync(
      new URL("../app/sign-in/page.tsx", import.meta.url),
      "utf8",
    );
    const billing = readFileSync(
      new URL("../app/abonnement/page.tsx", import.meta.url),
      "utf8",
    );
    expect(home).toContain('href="/mentions-legales"');
    expect(home).toContain('href="/confidentialite"');
    expect(home).toContain('href="/cgu"');
    expect(home).toContain("https://github.com/insociable/Webprobe");
    expect(home).not.toContain("codex/webprobe-audit-offres");
    expect(signIn).toContain('href="/cgu"');
    expect(signIn).toContain('href="/confidentialite"');
    expect(billing).toContain('href="/cgu"');
    expect(billing).toContain('href="/confidentialite"');
  });
});
