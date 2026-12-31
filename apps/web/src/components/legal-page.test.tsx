import { createElement } from "react";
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
  });

  it("states the passive scan limits", () => {
    const html = renderToStaticMarkup(createElement(CguPage));
    expect(html).toContain("Conditions générales");
    expect(html).toContain("preuve DNS");
    expect(html).toContain("[À COMPLÉTER]");
  });
});
