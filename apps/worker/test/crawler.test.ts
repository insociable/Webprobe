import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { resolvePageCap, resolveCrawlDelayMs } from "../src/crawler/config.js";
import {
  crawlerUserAgent,
  DEFAULT_CRAWLER_USER_AGENT,
} from "../src/crawler/identity.js";
import { classifyPageFailure } from "../src/crawler/page-errors.js";
import {
  HostPolitenessGate,
  parseRetryAfterMs,
} from "../src/crawler/politeness.js";
import {
  collectSitemapPageUrls,
  decodeSitemapBody,
  parseSitemapDocument,
} from "../src/crawler/sitemap.js";
import {
  canonicalizeCrawlUrl,
  isNonHtmlAssetUrl,
} from "../src/crawler/url-normalize.js";
import { resolveScanProfile } from "../src/scan-engine/profiles.js";

describe("crawler identity and caps", () => {
  it("identifies as WebProbe with the public robot page", () => {
    expect(DEFAULT_CRAWLER_USER_AGENT).toBe(
      "WebProbe/0.1.0 (+https://webprobe.fr/robot)",
    );
    expect(crawlerUserAgent({})).toBe(DEFAULT_CRAWLER_USER_AGENT);
    expect(
      crawlerUserAgent({ AGENCY_MONITOR_USER_AGENT: "AgencyMonitor/1.0" }),
    ).toBe(DEFAULT_CRAWLER_USER_AGENT);
    expect(crawlerUserAgent({ WEBPROBE_USER_AGENT: "CustomProbe/2.0" })).toBe(
      "CustomProbe/2.0",
    );
  });

  it("keeps current page caps unless an operator override is set", () => {
    expect(resolvePageCap("public_audit", {})).toBe(25);
    expect(resolvePageCap("verified_monitoring", {})).toBe(40);
    expect(resolvePageCap("verified_deep_audit", {})).toBe(60);
    expect(resolveScanProfile("public_audit").budget.pages).toBe(25);
    expect(
      resolvePageCap("public_audit", {
        WEBPROBE_MAX_PAGES_PUBLIC_AUDIT: "30",
      }),
    ).toBe(30);
    expect(
      resolvePageCap("verified_monitoring", {
        WEBPROBE_MAX_PAGES_VERIFIED_MONITORING: "250",
      }),
    ).toBe(100);
  });

  it("defaults crawl delay to 750 ms outside tests", () => {
    expect(resolveCrawlDelayMs({})).toBe(750);
    expect(resolveCrawlDelayMs({ WEBPROBE_CRAWL_DELAY_MS: "500" })).toBe(500);
  });
});

describe("URL canonicalization", () => {
  it("drops fragments and tracking params but keeps the original trailing slash", () => {
    expect(
      canonicalizeCrawlUrl(
        "https://EXAMPLE.com:443/About/?utm_source=x&gclid=1&page=2#top",
      ),
    ).toBe("https://example.com/About/?page=2");
    expect(canonicalizeCrawlUrl("https://example.com/")).toBe(
      "https://example.com/",
    );
  });

  it("skips non-HTML assets", () => {
    expect(isNonHtmlAssetUrl("https://example.com/doc.pdf")).toBe(true);
    expect(isNonHtmlAssetUrl("https://example.com/app.js")).toBe(true);
    expect(isNonHtmlAssetUrl("https://example.com/contact")).toBe(false);
  });
});

describe("politeness", () => {
  it("serializes requests per host and waits the configured delay", async () => {
    let now = 1_000;
    const sleeps: number[] = [];
    const gate = new HostPolitenessGate({
      delayMs: 500,
      concurrency: 1,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    const order: number[] = [];
    await Promise.all([
      gate.schedule("example.com", async () => {
        order.push(1);
      }),
      gate.schedule("example.com", async () => {
        order.push(2);
      }),
    ]);
    expect(order).toEqual([1, 2]);
    expect(sleeps[0]).toBe(500);
  });

  it("caps Retry-After", () => {
    expect(parseRetryAfterMs("2")).toBe(2_000);
    expect(parseRetryAfterMs("120")).toBe(10_000);
  });

  it("releases the host slot when acquire hits the deadline", async () => {
    let now = 1_000;
    const gate = new HostPolitenessGate({
      delayMs: 500,
      concurrency: 1,
      deadline: 1_200,
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    });
    await gate.schedule("example.com", async () => undefined);
    await expect(
      gate.schedule("example.com", async () => undefined),
    ).rejects.toThrow("Browser scan deadline exceeded");
    gate.setDeadline(10_000);
    await expect(gate.schedule("example.com", async () => "ok")).resolves.toBe(
      "ok",
    );
  });
});

describe("sitemap discovery", () => {
  it("reads urlsets, indexes and gzip bodies", async () => {
    const index = `<?xml version="1.0"?><sitemapindex>
      <sitemap><loc>https://example.com/pages.xml</loc></sitemap>
    </sitemapindex>`;
    const urlset = `<?xml version="1.0"?><urlset>
      <url><loc>https://example.com/from-sitemap</loc></url>
      <url><loc>https://example.com/doc.pdf</loc></url>
      <url><loc>https://outside.example/nope</loc></url>
    </urlset>`;
    expect(parseSitemapDocument(index).kind).toBe("index");
    const gzipped = gzipSync(Buffer.from(urlset, "utf8"));
    expect(decodeSitemapBody(gzipped)).toContain("from-sitemap");

    const urls = await collectSitemapPageUrls({
      origin: "https://example.com",
      robotsSitemaps: ["https://example.com/sitemap-index.xml"],
      fetchDocument: async (url) => {
        if (url.endsWith("/sitemap.xml")) {
          return { statusCode: 404, body: Buffer.alloc(0), finalUrl: url };
        }
        if (url.endsWith("/sitemap-index.xml")) {
          return {
            statusCode: 200,
            body: Buffer.from(index, "utf8"),
            finalUrl: url,
          };
        }
        return {
          statusCode: 200,
          body: gzipped,
          finalUrl: url,
        };
      },
    });
    expect(urls).toEqual(["https://example.com/from-sitemap"]);
  });
});

describe("page failure reasons", () => {
  it("classifies robots, timeout, status and size failures", () => {
    expect(
      classifyPageFailure({
        navigationFailed: false,
        statusCode: 200,
        robotsBlocked: true,
      }),
    ).toBe("robots-blocked");
    expect(
      classifyPageFailure({
        navigationFailed: true,
        statusCode: null,
        timedOut: true,
      }),
    ).toBe("timeout");
    expect(
      classifyPageFailure({ navigationFailed: false, statusCode: 404 }),
    ).toBe("http-4xx");
    expect(
      classifyPageFailure({ navigationFailed: false, statusCode: 503 }),
    ).toBe("http-5xx");
    expect(
      classifyPageFailure({
        navigationFailed: false,
        statusCode: 200,
        tooLarge: true,
      }),
    ).toBe("too-large");
  });
});
