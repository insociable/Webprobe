import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("public homepage copy", () => {
  const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

  it("speaks to local businesses and agencies without claiming a certification", () => {
    expect(source).toContain("Commerce ou activité locale");
    expect(source).toContain("Agence web");
    expect(source).toContain("ne réalise pas de test");
    expect(source).toContain("proPriceCents");
    expect(source).toContain("souscriptions");
  });
});
