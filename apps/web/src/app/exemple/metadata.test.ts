import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("example page metadata", () => {
  it("defines its own title, description, Open Graph and Twitter tags", () => {
    const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(source).toContain("title: exampleTitle");
    expect(source).toContain("description: exampleDescription");
    expect(source).toContain("openGraph:");
    expect(source).toContain('url: "https://webprobe.fr/exemple"');
    expect(source).toContain("twitter:");
    expect(source).toContain("Exemple de bilan mensuel | WebProbe");
  });
});
