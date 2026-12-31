import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "../../app/sitemap";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap legal pages", () => {
  it("omits legal URLs when the server flag is off", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "0");
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://webprobe.fr/exemple",
      "https://webprobe.fr/",
      "https://webprobe.fr/robot",
    ]);
  });

  it("includes legal URLs when the server flag is on", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "1");
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://webprobe.fr/exemple",
      "https://webprobe.fr/",
      "https://webprobe.fr/robot",
      "https://webprobe.fr/mentions-legales",
      "https://webprobe.fr/confidentialite",
      "https://webprobe.fr/cgu",
    ]);
  });
});
