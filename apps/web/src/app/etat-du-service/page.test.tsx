import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { collectPublicReadiness } = vi.hoisted(() => ({
  collectPublicReadiness: vi.fn(),
}));

vi.mock("../../lib/health-readiness", () => ({
  collectPublicReadiness,
}));

import ServiceStatusPage from "./page";

describe("human-readable service status page", () => {
  beforeEach(() => {
    collectPublicReadiness.mockReset();
  });

  it("shows OK when every public check is up", async () => {
    collectPublicReadiness.mockResolvedValue({
      status: "ready",
      checks: {
        database: "up",
        valkey: "up",
        worker: "up",
        queue: "up",
        browser: "up",
      },
      checkedAt: "2026-12-31T10:00:00.000Z",
    });

    const html = renderToStaticMarkup(await ServiceStatusPage());
    expect(html).toContain("État du service");
    expect(html).toContain("OK");
    expect(html).toContain("Disponible");
    expect(html).not.toContain("DATABASE_URL");
    expect(html).not.toContain("scansRunning");
  });

  it("shows Dégradé when a public check is down", async () => {
    collectPublicReadiness.mockResolvedValue({
      status: "degraded",
      checks: {
        database: "up",
        valkey: "down",
        worker: "down",
        queue: "down",
        browser: "down",
      },
      checkedAt: "2026-12-31T10:00:00.000Z",
    });

    const html = renderToStaticMarkup(await ServiceStatusPage());
    expect(html).toContain("Dégradé");
    expect(html).toContain("Indisponible");
  });
});
