import { describe, expect, it } from "vitest";
import type { DnsResolver } from "@agency-saas/security";
import {
  collectCspPolicies,
  inspectSecurityHeaders,
  probeHttpTarget,
  type HttpRequester,
} from "../src/http-probe.js";

const publicResolver: DnsResolver = async (hostname) => [
  {
    address: hostname === "example.com" ? "93.184.216.34" : "1.1.1.1",
    family: 4,
  },
];

describe("inspectSecurityHeaders", () => {
  it("expects HSTS only for HTTPS", () => {
    const headers = { "strict-transport-security": "max-age=31536000" };
    const https = inspectSecurityHeaders(headers, "https:");
    const http = inspectSecurityHeaders(headers, "http:");

    expect(
      https.find((item) => item.name === "strict-transport-security"),
    ).toMatchObject({ expected: true, present: true });
    expect(
      http.find((item) => item.name === "strict-transport-security"),
    ).toMatchObject({ expected: false, present: true });
  });
});
describe("probeHttpTarget", () => {
  it("returns only report-safe headers and probe metadata", async () => {
    const requester: HttpRequester = async (target) => {
      expect(target.addresses).toEqual(["93.184.216.34"]);
      return {
        statusCode: 200,
        durationMs: 42,
        tls: {
          protocol: "TLSv1.3",
          cipher: "TLS_AES_256_GCM_SHA384",
          validFrom: "Jan 1 00:00:00 2026 GMT",
          validTo: "Jan 1 00:00:00 2027 GMT",
        },
        headers: {
          "content-type": "text/html",
          "content-security-policy": "default-src 'self'",
          "set-cookie": ["session=secret; HttpOnly"],
        },
      };
    };

    const result = await probeHttpTarget("https://example.com", {
      resolver: publicResolver,
      requester,
    });

    expect(result).toMatchObject({
      ok: true,
      finalUrl: "https://example.com/",
      statusCode: 200,
      durationMs: 42,
    });
    if (!result.ok) {
      throw new Error("Expected successful HTTP probe");
    }

    expect(result.headers).toEqual({
      "content-security-policy": "default-src 'self'",
      "content-type": "text/html",
    });
    expect(result.headers).not.toHaveProperty("set-cookie");
    expect(
      result.securityHeaders.find(
        (item) => item.name === "content-security-policy",
      ),
    ).toMatchObject({ expected: true, present: true });
  });

  it("collects cookie attributes in Deep without persisting cookie values", async () => {
    const result = await probeHttpTarget("https://example.com", {
      resolver: publicResolver,
      collectDeepMetadata: true,
      requester: async () => ({
        statusCode: 200,
        durationMs: 1,
        tls: null,
        headers: {
          "set-cookie": [
            "__Host-session=secret=value; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600",
            "prefs=private; Domain=example.com; Expires=Wed, 21 Oct 2030 07:28:00 GMT",
          ],
        },
      }),
    });
    expect(result).toMatchObject({
      ok: true,
      cookies: [
        {
          name: "__Host-session",
          secure: true,
          httpOnly: true,
          sameSite: "Lax",
          path: "/",
          maxAge: "3600",
        },
        {
          name: "prefs",
          domain: "example.com",
          expires: "Wed, 21 Oct 2030 07:28:00 GMT",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("secret=value");
    expect(JSON.stringify(result)).not.toContain("private");
  });

  it("revalidates redirects while redacting query strings from results", async () => {
    const requestedHosts: string[] = [];
    const requestedUrls: string[] = [];
    const requester: HttpRequester = async (target) => {
      requestedHosts.push(target.hostname);
      requestedUrls.push(target.url.toString());
      if (target.hostname === "example.com") {
        return {
          statusCode: 302,
          durationMs: 10,
          tls: null,
          headers: {
            location: "https://redirect.example/final?token=secret#fragment",
          },
        };
      }
      return {
        statusCode: 200,
        durationMs: 15,
        tls: null,
        headers: { "content-type": "text/html" },
      };
    };

    const result = await probeHttpTarget("https://example.com/start", {
      resolver: publicResolver,
      requester,
    });

    expect(requestedHosts).toEqual(["example.com", "redirect.example"]);
    expect(requestedUrls[1]).toContain("?token=secret");
    expect(result).toMatchObject({
      ok: true,
      finalUrl: "https://redirect.example/final",
      durationMs: 25,
      redirects: [
        {
          statusCode: 302,
          from: "https://example.com/start",
          to: "https://redirect.example/final",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("token=secret");
  });
  it("rejects a redirect toward a private LAN address before a second connection", async () => {
    let requestCount = 0;
    const requester: HttpRequester = async () => {
      requestCount += 1;
      return {
        statusCode: 302,
        durationMs: 5,
        tls: null,
        headers: { location: "http://192.168.1.20/admin" },
      };
    };

    await expect(
      probeHttpTarget("https://example.com", {
        resolver: publicResolver,
        requester,
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });

    expect(requestCount).toBe(1);
  });
  it("rejects an unsafe redirect before a second connection", async () => {
    let requestCount = 0;
    const requester: HttpRequester = async () => {
      requestCount += 1;
      return {
        statusCode: 302,
        durationMs: 5,
        tls: null,
        headers: { location: "http://2130706433/private" },
      };
    };

    await expect(
      probeHttpTarget("https://example.com", {
        resolver: publicResolver,
        requester,
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });

    expect(requestCount).toBe(1);
  });

  it("classifies request timeouts without leaking raw errors", async () => {
    const requester: HttpRequester = async () => {
      const error = new Error(
        "secret upstream detail",
      ) as NodeJS.ErrnoException;
      error.code = "ETIMEDOUT";
      throw error;
    };
    const result = await probeHttpTarget("https://example.com", {
      resolver: publicResolver,
      requester,
    });

    expect(result).toEqual({
      ok: false,
      targetUrl: "https://example.com/",
      redirects: [],
      error: { kind: "timeout", code: "ETIMEDOUT" },
    });
    expect(JSON.stringify(result)).not.toContain("secret upstream detail");
  });

  it("stops after the configured redirect limit", async () => {
    const requester: HttpRequester = async (target) => ({
      statusCode: 302,
      durationMs: 1,
      tls: null,
      headers: { location: target.url.toString() },
    });

    const result = await probeHttpTarget("https://example.com", {
      resolver: publicResolver,
      requester,
      maxRedirects: 1,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { kind: "redirect", code: "TOO_MANY_REDIRECTS" },
    });
  });
});

describe("probe failure classification", () => {
  it("classifies certificate failures as TLS errors", async () => {
    const requester: HttpRequester = async () => {
      const error = new Error("certificate detail") as NodeJS.ErrnoException;
      error.code = "CERT_NOT_YET_VALID";
      throw error;
    };

    const result = await probeHttpTarget("https://example.com", {
      resolver: publicResolver,
      requester,
    });

    expect(result).toEqual({
      ok: false,
      targetUrl: "https://example.com/",
      redirects: [],
      error: { kind: "tls", code: "CERT_NOT_YET_VALID" },
    });
  });
});

describe("bounded CSP transport metadata", () => {
  it("keeps repeated fields separate and removes nonce and URL parameters", async () => {
    let requests = 0;
    const result = await probeHttpTarget("https://example.com/", {
      resolver: publicResolver,
      collectDeepMetadata: true,
      requester: async () => {
        requests++;
        return {
          statusCode: 200,
          durationMs: 1,
          tls: null,
          headers: {
            "content-security-policy":
              "script-src 'nonce-secret123'; report-uri https://report.example/path?token=secret /local?key=private",
            "set-cookie": ["session=private; Secure"],
          },
          rawHeaders: [
            "Content-Security-Policy",
            "script-src 'nonce-secret123'; report-uri https://report.example/path?token=secret /local?key=private",
            "Content-Security-Policy",
            "frame-ancestors 'self'",
            "Content-Security-Policy-Report-Only",
            "default-src *",
          ],
        };
      },
    });
    expect(requests).toBe(1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cspPolicies).toMatchObject({
      enforced: [
        "script-src 'nonce-redacted'; report-uri https://report.example/path /local",
        "frame-ancestors 'self'",
      ],
      reportOnly: ["default-src *"],
      limited: false,
    });
    expect(JSON.stringify(result)).not.toContain("secret123");
    expect(JSON.stringify(result)).not.toContain("token=secret");
    expect(JSON.stringify(result)).not.toContain("key=private");
    expect(JSON.stringify(result)).not.toContain("session=private");
  });

  it("marks missing field boundaries and excess occurrences as limited", () => {
    expect(
      collectCspPolicies({
        "content-security-policy": "default-src 'self', script-src 'none'",
      }),
    ).toMatchObject({
      enforced: ["default-src 'self'", "script-src 'none'"],
      limited: false,
    });
    const rawHeaders = Array.from({ length: 5 }, (_, index) => [
      "Content-Security-Policy",
      "default-src " + index,
    ]).flat();
    const collected = collectCspPolicies({}, rawHeaders);
    expect(collected.enforced).toHaveLength(4);
    expect(collected.limited).toBe(true);
    const truncated = collectCspPolicies({}, [
      "Content-Security-Policy",
      "a".repeat(8200),
    ]);
    expect(truncated.limited).toBe(true);
    expect(truncated.enforced[0]?.length).toBeLessThanOrEqual(8192);
  });
});

describe("CSP confidentiality counterexamples", () => {
  it("redacts credentials and incomplete or invalid nonce expressions", () => {
    const collected = collectCspPolicies({}, [
      "Content-Security-Policy",
      "script-src 'nonce-!!!' 'unsafe-inline'; report-uri https://user:password@report.example/collect?token=secret /local?key=private collect?secret=bare //user:password@report.example/collect?secret=relative; script-src-elem 'nonce-incomplete",
    ]);
    expect(collected.enforced[0]).toContain("'nonce-[invalid]'");
    for (const value of [
      "user:password",
      "token=secret",
      "key=private",
      "secret=bare",
      "secret=relative",
      "nonce-incomplete",
      "nonce-!!!",
    ])
      expect(JSON.stringify(collected)).not.toContain(value);
  });
});
