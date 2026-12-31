import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import type { DnsResolver } from "@agency-saas/security";
import { probeHttpTarget, type HttpRequester } from "../src/http-probe.js";
import { runBrowserScan } from "../src/browser-scan.js";
import { readBoundedStream } from "../src/crawler/bounded-stream.js";

const publicResolver: DnsResolver = async (hostname) => {
  if (hostname === "internal.example") {
    return [{ address: "10.0.0.8", family: 4 }];
  }
  if (hostname === "metadata.example") {
    return [{ address: "169.254.169.254", family: 4 }];
  }
  if (hostname === "linklocal.example") {
    return [{ address: "169.254.1.1", family: 4 }];
  }
  return [{ address: "93.184.216.34", family: 4 }];
};

describe("scan safety boundaries", () => {
  it("blocks private, loopback, link-local and metadata answers after DNS", async () => {
    await expect(
      probeHttpTarget("https://internal.example/", {
        resolver: publicResolver,
        requester: async () => {
          throw new Error("must not connect");
        },
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });
    await expect(
      probeHttpTarget("https://metadata.example/", {
        resolver: publicResolver,
        requester: async () => {
          throw new Error("must not connect");
        },
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });
    await expect(
      probeHttpTarget("http://127.0.0.1/", {
        resolver: publicResolver,
        requester: async () => {
          throw new Error("must not connect");
        },
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });
    await expect(
      probeHttpTarget("https://linklocal.example/", {
        resolver: publicResolver,
        requester: async () => {
          throw new Error("must not connect");
        },
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });
  });

  it("revalidates every redirect against SSRF rules", async () => {
    const requester: HttpRequester = async () => ({
      statusCode: 302,
      durationMs: 1,
      tls: null,
      headers: { location: "http://169.254.169.254/latest/meta-data" },
    });
    await expect(
      probeHttpTarget("https://example.com/", {
        resolver: publicResolver,
        requester,
      }),
    ).rejects.toMatchObject({ code: "non-public-ip" });
  });

  it("stops after the configured redirect limit", async () => {
    const requester: HttpRequester = async (target) => ({
      statusCode: 302,
      durationMs: 1,
      tls: null,
      headers: { location: target.url.toString() },
    });
    const result = await probeHttpTarget("https://example.com/", {
      resolver: publicResolver,
      requester,
      maxRedirects: 2,
    });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "redirect", code: "TOO_MANY_REDIRECTS" },
    });
  });

  it("rejects oversized bodies while streaming, without relying on Content-Length", async () => {
    const stream = Readable.from([Buffer.alloc(12, 97), Buffer.alloc(12, 98)]);
    await expect(readBoundedStream(stream, 16)).rejects.toMatchObject({
      code: "ERR_RESPONSE_TOO_LARGE",
    });
    await expect(
      readBoundedStream(Readable.from([Buffer.from("ok")]), 16),
    ).resolves.toEqual(Buffer.from("ok"));
  });

  it("honours the total browser scan time budget", async () => {
    let currentUrl = "about:blank";
    const fakePage = {
      on: () => fakePage,
      goto: async (url: string) => {
        currentUrl = url;
        return { status: () => 200 };
      },
      url: () => currentUrl,
      waitForTimeout: async () => undefined,
      locator: () => ({ evaluateAll: async () => [] }),
    };

    await expect(
      runBrowserScan("https://example.com/", {
        resolver: publicResolver,
        scanTimeoutMs: 100,
        crawlDelayMs: 0,
        loadSitemapUrls: async () => [],
        createSession: async () =>
          ({
            browser: {},
            context: { newPage: async () => fakePage },
            proxy: {},
            pageCount: () => 1,
            close: async () => undefined,
          }) as never,
        analyzeAccessibility: async () => new Promise(() => undefined),
      }),
    ).resolves.toMatchObject({
      scannerV2: { crawl: { timeBudgetReached: true } },
    });
  });
});
