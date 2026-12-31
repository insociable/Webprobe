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

  it("revalidates SSRF on redirects and follows a public hop", async () => {
    const resolver = async (hostname: string) => {
      if (hostname === "private-hop.example") {
        return [{ address: "127.0.0.1", family: 4 as const }];
      }
      return [{ address: "1.1.1.1", family: 4 as const }];
    };
    const redirected = await runUptimeHttpCheck("https://start.example/", {
      resolver,
      requester: async (target) => {
        if (target.hostname === "start.example") {
          return {
            statusCode: 302,
            location: "https://private-hop.example/",
            durationMs: 5,
            tlsDaysRemaining: 40,
          };
        }
        return {
          statusCode: 200,
          location: null,
          durationMs: 5,
          tlsDaysRemaining: 40,
        };
      },
    });
    expect(redirected.ok).toBe(false);
    if (!redirected.ok) expect(redirected.errorKind).toBe("ssrf");

    const followed = await runUptimeHttpCheck("https://start.example/", {
      resolver,
      requester: async (target) => {
        if (target.hostname === "start.example") {
          return {
            statusCode: 302,
            location: "https://final.example/",
            durationMs: 4,
            tlsDaysRemaining: 30,
          };
        }
        return {
          statusCode: 200,
          location: null,
          durationMs: 6,
          tlsDaysRemaining: 30,
        };
      },
    });
    expect(followed.ok).toBe(true);
    if (followed.ok) expect(followed.finalUrl).toContain("final.example");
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
