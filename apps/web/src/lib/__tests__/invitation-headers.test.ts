import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("invitation referrer policy", () => {
  it("sets no-referrer on invitation routes without changing the global policy", () => {
    const config = readFileSync(
      new URL("../../../next.config.ts", import.meta.url),
      "utf8",
    );
    expect(config).toContain(
      '{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }',
    );
    expect(config).toContain('source: "/invitations/:path*"');
    expect(config).toContain(
      '{ key: "Referrer-Policy", value: "no-referrer" }',
    );
  });
});
