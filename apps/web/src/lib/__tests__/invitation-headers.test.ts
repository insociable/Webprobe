import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("invitation referrer policy", () => {
  it("sets same-origin on invitation routes without changing the global policy", () => {
    const config = readFileSync(
      new URL("../../../next.config.ts", import.meta.url),
      "utf8",
    );
    expect(config).toContain(
      '{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }',
    );

    const invitationRule = config.match(
      /source:\s*"\/invitations\/:path\*"[\s\S]*?headers:\s*\[([\s\S]*?)\]/,
    );
    expect(invitationRule?.[1]).toContain(
      '{ key: "Referrer-Policy", value: "same-origin" }',
    );
    expect(invitationRule?.[1]).not.toContain("no-referrer");

    const reportRule = config.match(
      /source:\s*"\/r\/:path\*"[\s\S]*?headers:\s*\[([\s\S]*?)\]/,
    );
    expect(reportRule?.[1]).toContain(
      '{ key: "Referrer-Policy", value: "no-referrer" }',
    );
  });
});
