import { describe, expect, it } from "vitest";
import { extraUrlAllowed, runUptimeHttpCheck } from "../src/uptime-check.js";

describe("uptime HTTP checks SSRF", () => {
  it("rejects a hostname that resolves to a private address", async () => {
    const result = await runUptimeHttpCheck("https://uptime-ssrf.example/", {
      resolver: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe("ssrf");
    }
  });

  it("rejects localhost literals before connecting", async () => {
    const result = await runUptimeHttpCheck("http://127.0.0.1/");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe("ssrf");
    }
  });

  it("allows extra URLs only on the verified host or its subdomains", () => {
    expect(
      extraUrlAllowed("https://example.com/", "https://status.example.com/"),
    ).toBe(true);
    expect(
      extraUrlAllowed("https://example.com/", "https://evil.example.net/"),
    ).toBe(false);
  });
});
