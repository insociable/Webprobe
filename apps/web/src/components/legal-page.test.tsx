import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import MentionsLegalesPage from "../app/mentions-legales/page";
import ConfidentialitePage from "../app/confidentialite/page";
import CguPage from "../app/cgu/page";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("legal pages", () => {
  it("marks unknown publisher identity instead of inventing it", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "1");
    const html = renderToStaticMarkup(createElement(MentionsLegalesPage));
    expect(html).toContain("Mentions légales");
    expect(html).toContain("[À COMPLÉTER]");
    expect(html).toContain("SIRET");
    expect(html).not.toMatch(/\b\d{14}\b/);
  });

  it("describes account data and public audits", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "1");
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
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "1");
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
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "1");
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

  it("hides unfinished legal pages when the server flag is off", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "0");
    expect(() =>
      renderToStaticMarkup(createElement(MentionsLegalesPage)),
    ).toThrow();
    expect(() =>
      renderToStaticMarkup(createElement(ConfidentialitePage)),
    ).toThrow();
    expect(() => renderToStaticMarkup(createElement(CguPage))).toThrow();
  });
});

describe("public legal links", () => {
  it("keeps legal destinations behind the server flag", () => {
    const home = readFileSync(
      new URL("../app/page.tsx", import.meta.url),
      "utf8",
    );
    const signIn = readFileSync(
      new URL("../app/sign-in/sign-in-client.tsx", import.meta.url),
      "utf8",
    );
    const billing = readFileSync(
      new URL("../app/abonnement/page.tsx", import.meta.url),
      "utf8",
    );
    expect(home).toContain("legalPagesEnabled");
    expect(home).toContain('href="/mentions-legales"');
    expect(home).toContain('href="/confidentialite"');
    expect(home).toContain('href="/cgu"');
    expect(home).toContain("https://github.com/insociable/Webprobe");
    expect(home).not.toContain("codex/webprobe-audit-offres");
    expect(signIn).toContain("legalPagesEnabled");
    expect(signIn).toContain('href="/cgu"');
    expect(signIn).toContain('href="/confidentialite"');
    expect(billing).toContain("legalPagesEnabled");
    expect(billing).toContain('href="/cgu"');
    expect(billing).toContain('href="/confidentialite"');
  });
});
