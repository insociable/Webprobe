import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound, { metadata } from "./not-found";

describe("French not-found page", () => {
  it("renders French copy with links to home and sign-in", () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("Page introuvable");
    expect(html).toContain("Erreur 404");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Retour à l’accueil");
    expect(html).toContain("Connexion");
    expect(metadata.title).toBe("Page introuvable | WebProbe");
  });
});
