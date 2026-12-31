import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import RobotPage, { metadata } from "./page";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public crawler information page", () => {
  it("explains the WebProbe robot, blocking rules and contact path in French", () => {
    vi.stubEnv("WEBPROBE_LEGAL_PAGES_ENABLED", "0");
    const html = renderToStaticMarkup(<RobotPage />);
    expect(html).toContain("Robot d’exploration WebProbe");
    expect(html).toContain("WebProbe/0.1.0 (+https://webprobe.fr/robot)");
    expect(html).toContain("User-agent: WebProbe");
    expect(html).toContain("Disallow: /");
    expect(html).toContain("Disallow: /");
    expect(html).toContain("Aucune adresse de contact publique");
    expect(html).not.toContain("SECURITY.md");
    expect(html).not.toContain("politique de sécurité");
    expect(html).not.toContain("@");
    expect(metadata.title).toBe("Robot d’exploration | WebProbe");
  });
});
