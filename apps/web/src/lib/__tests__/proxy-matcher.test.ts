import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("CSP proxy matcher", () => {
  it("does not skip HTML prefetch responses", () => {
    const source = readFileSync(
      new URL("../../proxy.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain("Content-Security-Policy");
    expect(source).not.toContain("next-router-prefetch");
    expect(source).not.toContain('value: "prefetch"');
  });
});
