import { compressionAccepted } from "./scanner-v2/performance-metadata.js";
import { AxeBuilder } from "@axe-core/playwright";
import pino from "pino";
import {
  assertPublicHttpUrl,
  defaultDnsResolver,
  type DnsResolver,
} from "@agency-saas/security";
import type { Page, Request, Response } from "playwright";
import {
  browserUserAgent,
  createIsolatedBrowserSession,
  type BrowserRequestPolicyInput,
  type BrowserRuntimeOptions,
  type IsolatedBrowserSession,
} from "./browser-runtime.js";
import {
  fetchBoundedBytesResource,
  fetchBoundedTextResource,
} from "./http-probe.js";
import {
  DEFAULT_MAX_DOCUMENT_BYTES,
  DEFAULT_MAX_SITEMAP_BYTES,
  resolveCrawlDelayMs,
  resolveHostConcurrency,
} from "./crawler/config.js";
import { crawlerRobotsToken } from "./crawler/identity.js";
import {
  classifyPageFailure,
  isDocumentTooLargeError,
  isTimeoutError,
} from "./crawler/page-errors.js";
import {
  HostPolitenessGate,
  isRetryableStatus,
  isScanDeadlineError,
  parseRetryAfterMs,
  retryBackoffMs,
  sleepCappedByDeadline,
} from "./crawler/politeness.js";
import { collectSitemapPageUrls } from "./crawler/sitemap.js";
import {
  DocumentTooLargeError,
  watchMainDocumentSize,
  type DocumentSizeGuard,
} from "./crawler/document-size-guard.js";
import {
  canonicalizeCrawlUrl,
  crawlPathDepth,
  crawlVisitKey,
} from "./crawler/url-normalize.js";
import { resolveScanProfile } from "./scan-engine/profiles.js";
import type {
  AccessibilityViolationObservation,
  BrowserPageObservation,
} from "./browser-findings.js";
import {
  CrawlCoverageTracker,
  classifyCrawlCandidate,
  type CrawlCandidate,
  type CrawlCoverage,
} from "./scanner-v2/crawl.js";
import {
  NetworkObservationCollector,
  type NetworkObservation,
  type NetworkResourceType,
} from "./scanner-v2/network.js";
import {
  createLabPerformanceObservation,
  type LabPerformanceObservation,
} from "./scanner-v2/performance.js";
import {
  installLabPerformanceObserver,
  readLabPerformanceSnapshot,
  type BrowserLabRuntimeSnapshot,
} from "./scanner-v2/performance-runtime.js";
import {
  analyzeSeoPage,
  findDuplicateSeoTitles,
  type SeoPageObservation,
  type SeoSignal,
} from "./scanner-v2/seo.js";
import { extractSeoDocumentFacts } from "./scanner-v2/seo-runtime.js";
import {
  isRobotsPathAllowed,
  MAX_ROBOTS_BYTES,
  parseRobotsTxt,
  type RobotsPolicy,
} from "./scanner-v2/robots.js";
import { isAllowedCanonicalOriginShift, observeUrl } from "./scanner-v2/url.js";

export type BrowserScreenshot = {
  data: Buffer;
  mediaType: "image/jpeg";
};

export type BrowserScanResult = {
  pagesVisited: number;
  observations: BrowserPageObservation[];
  screenshot: BrowserScreenshot | null;
  scannerV2: {
    crawl: CrawlCoverage;
    network: NetworkObservation;
    performance: LabPerformanceObservation[];
    seo: { pages: SeoPageObservation[]; signals: SeoSignal[] };
    completeness: ScannerV2Completeness;
  };
};

export type ScannerV2AnalyzerStatus = "complete" | "partial" | "unavailable";

export type ScannerV2Completeness = {
  crawl: {
    status: ScannerV2AnalyzerStatus;
    linkExtractionFailureCount: number;
  };
  network: {
    status: ScannerV2AnalyzerStatus;
    captureFailureCount: number;
  };
  performance: {
    status: ScannerV2AnalyzerStatus;
    eligiblePageCount: number;
    observedPageCount: number;
    observerInstalled: boolean;
  };
  seo: {
    status: ScannerV2AnalyzerStatus;
    eligiblePageCount: number;
    observedPageCount: number;
  };
};

export type PublicRobotsLoadResult = {
  policy: RobotsPolicy | null;
  unavailable: boolean;
};

export type PublicRobotsLoader = (
  origin: string,
  deadline: number,
  userAgent: string,
) => Promise<PublicRobotsLoadResult>;

export type BrowserScanOptions = {
  resolver?: DnsResolver;
  scanMode?: "public_audit" | "verified_monitoring";
  maxPages?: number;
  navigationTimeoutMs?: number;
  scanTimeoutMs?: number;
  networkCaptureTimeoutMs?: number;
  checkAccessibility?: boolean;
  captureScreenshot?: boolean;
  loadRobotsPolicy?: PublicRobotsLoader;
  loadSitemapUrls?: (
    origin: string,
    robotsSitemaps: readonly string[],
    deadline: number,
    userAgent: string,
  ) => Promise<string[]>;
  crawlDelayMs?: number;
  createSession?: (
    options: BrowserRuntimeOptions,
  ) => Promise<IsolatedBrowserSession>;
  analyzeAccessibility?: (
    page: Page,
  ) => Promise<AccessibilityViolationObservation[]>;
};

type CrawlTarget = {
  candidate: CrawlCandidate;
  sourcePageUrl: string | null;
  depth: number;
  fromSitemap: boolean;
};

const crawlLogger = pino({ name: "scanner-crawl" });

function boundedCrawlPages(value: number | undefined, cap: number): number {
  return Math.max(1, Math.min(value ?? cap, cap));
}

function boundedNavigationTimeout(value?: number): number {
  return Math.max(1_000, Math.min(value ?? 20_000, 60_000));
}

function boundedScanTimeout(value: number | undefined, cap: number): number {
  return Math.max(100, Math.min(value ?? cap, cap));
}

function boundedNetworkCaptureTimeout(value?: number): number {
  return Math.max(100, Math.min(value ?? 2_500, 5_000));
}

function isSafePublicAuditRedirect(from: URL, to: URL): boolean {
  if (
    !["http:", "https:"].includes(from.protocol) ||
    !["http:", "https:"].includes(to.protocol) ||
    to.username ||
    to.password
  ) {
    return false;
  }
  if (from.protocol === "https:" && to.protocol === "http:") {
    return false;
  }
  return (
    from.origin === to.origin ||
    isAllowedCanonicalOriginShift(from.toString(), to.toString())
  );
}

async function loadPublicRobotsPolicy(
  origin: string,
  deadline: number,
  userAgent: string,
  resolver: DnsResolver,
): Promise<PublicRobotsLoadResult> {
  const robotsUrl = new URL("/robots.txt", origin).toString();
  const timeoutMs = Math.min(5_000, remainingScanTime(deadline));
  const result = await withinTimeout(
    fetchBoundedTextResource(robotsUrl, {
      resolver,
      timeoutMs,
      maxRedirects: 3,
      maxBytes: MAX_ROBOTS_BYTES,
      userAgent,
      allowRedirect: isSafePublicAuditRedirect,
    }),
    timeoutMs,
    "robots.txt collection timed out",
  ).catch(() => null);

  if (!result) {
    return { policy: null, unavailable: true };
  }
  if (result.statusCode === 404 || result.statusCode === 410) {
    return {
      policy: { rules: [], sitemaps: [], crawlDelayMs: null },
      unavailable: false,
    };
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return { policy: null, unavailable: true };
  }

  const policy = parseRobotsTxt(result.text, crawlerRobotsToken(userAgent), {
    // fetchBoundedTextResource only resolves after EOF and rejects > maxBytes.
    completeAtByteLimit: true,
  });
  if (policy.unavailableReason) {
    return { policy: null, unavailable: true };
  }
  return { policy, unavailable: false };
}

function sortCrawlQueue(pending: CrawlTarget[]): void {
  pending.sort((left, right) => {
    if (left.depth !== right.depth) return left.depth - right.depth;
    if (left.fromSitemap !== right.fromSitemap) {
      return left.fromSitemap ? -1 : 1;
    }
    return 0;
  });
}

async function loadSitemapPageUrls(
  origin: string,
  robotsSitemaps: readonly string[],
  deadline: number,
  userAgent: string,
  resolver: DnsResolver,
): Promise<string[]> {
  return collectSitemapPageUrls({
    origin,
    robotsSitemaps,
    fetchDocument: async (url) => {
      const timeoutMs = Math.min(5_000, remainingScanTime(deadline));
      try {
        const result = await fetchBoundedBytesResource(url, {
          resolver,
          timeoutMs,
          maxRedirects: 3,
          maxBytes: DEFAULT_MAX_SITEMAP_BYTES,
          userAgent,
          allowRedirect: isSafePublicAuditRedirect,
        });
        return {
          statusCode: result.statusCode,
          body: result.body,
          finalUrl: result.finalUrl,
        };
      } catch (error) {
        if (isScanDeadlineError(error) || Date.now() >= deadline) {
          throw error;
        }
        return null;
      }
    },
  });
}

async function measureDocumentBytes(
  response: Response | null | undefined,
): Promise<number | null> {
  if (!response || typeof response.body !== "function") return null;
  try {
    const body = await response.body();
    return body.byteLength;
  } catch {
    return null;
  }
}

function visitKey(rawUrl: string): string {
  return crawlVisitKey(rawUrl) ?? rawUrl;
}

function remainingScanTime(deadline: number): number {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    throw new Error("Browser scan deadline exceeded");
  }
  return remaining;
}

async function withinTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const maxScreenshotBytes = 2 * 1024 * 1024;

async function capturePrimaryScreenshot(
  page: Page,
): Promise<BrowserScreenshot | null> {
  try {
    const data = await page.screenshot({
      type: "jpeg",
      quality: 70,
      fullPage: false,
      animations: "disabled",
      caret: "hide",
    });

    if (data.length === 0 || data.length > maxScreenshotBytes) {
      return null;
    }

    return {
      data,
      mediaType: "image/jpeg",
    };
  } catch {
    return null;
  }
}

function reportSafeUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  return url.toString();
}

function safeRuleId(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return normalized || "unknown";
}

function networkResourceType(value: string): NetworkResourceType {
  switch (value) {
    case "document":
    case "stylesheet":
    case "script":
    case "image":
    case "font":
    case "xhr":
    case "fetch":
    case "media":
      return value;
    default:
      return "other";
  }
}

function pageViewport(page: Page): { width: number; height: number } {
  const compatiblePage = page as unknown as {
    viewportSize?: () => { width: number; height: number } | null;
  };
  return compatiblePage.viewportSize?.() ?? { width: 1280, height: 720 };
}
export function normalizeInternalLink(
  rawHref: string,
  currentPageUrl: string,
  crawlOrigin: string,
): string | null {
  let url: URL;
  try {
    url = new URL(rawHref, currentPageUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }
  if (url.username || url.password || url.origin !== crawlOrigin) {
    return null;
  }

  return canonicalizeCrawlUrl(url.toString());
}

async function defaultAccessibilityAnalyzer(
  page: Page,
): Promise<AccessibilityViolationObservation[]> {
  // Legacy mode keeps axe inside the existing page/context. The default
  // partial runner opens a temporary blank page, which our one-page browser
  // boundary intentionally rejects.
  const result = await new AxeBuilder({ page }).setLegacyMode(true).analyze();

  return result.violations.map((violation) => ({
    ruleId: safeRuleId(violation.id),
    impact:
      violation.impact === "minor" ||
      violation.impact === "moderate" ||
      violation.impact === "serious" ||
      violation.impact === "critical"
        ? violation.impact
        : null,
    nodeCount: violation.nodes.length,
  }));
}
async function extractPageHrefs(page: Page): Promise<string[]> {
  return page.locator("a[href]").evaluateAll((anchors) =>
    anchors.slice(0, 100).flatMap((anchor) => {
      const href = (anchor as unknown as { href?: unknown }).href;
      return typeof href === "string" && href ? [href] : [];
    }),
  );
}

function trackPromise(
  pending: Set<Promise<void>>,
  work: Promise<void>,
  onFailure: () => void,
): void {
  const handled = work.catch(() => onFailure());
  pending.add(handled);
  void handled.finally(() => pending.delete(handled));
}

function responseRobotsDirectives(response: Response | null): {
  values: string[];
  truncated: boolean;
} {
  if (!response) {
    return { values: [], truncated: false };
  }
  try {
    const value = response.headers()["x-robots-tag"];
    if (typeof value !== "string") {
      return { values: [], truncated: false };
    }
    const preview = value.slice(0, 512);
    if (!preview.trim()) {
      return { values: [], truncated: value.length > 512 };
    }
    return {
      values: [preview],
      truncated: value.length > 512,
    };
  } catch {
    return { values: [], truncated: false };
  }
}

function analyzerStatus(
  eligiblePageCount: number,
  observedPageCount: number,
): ScannerV2AnalyzerStatus {
  if (eligiblePageCount === 0 || observedPageCount === 0) {
    return "unavailable";
  }
  return observedPageCount < eligiblePageCount ? "partial" : "complete";
}

async function recordNetworkResponse(
  response: Response,
  pageUrl: string,
  collector: NetworkObservationCollector,
): Promise<void> {
  const request = response.request();
  const [headers, sizes] = await Promise.all([
    response.allHeaders().catch(() => null),
    request.sizes().catch(() => null),
  ]);
  collector.recordResponse(
    {
      pageUrl,
      resourceUrl: response.url(),
      resourceType: networkResourceType(request.resourceType()),
      statusCode: response.status(),
      transferBytes: sizes
        ? sizes.responseBodySize + sizes.responseHeadersSize
        : null,
      cacheControl: headers?.["cache-control"] ?? null,
      contentEncoding: headers?.["content-encoding"] ?? null,
      encodedBodyBytes: sizes?.responseBodySize ?? null,
      declaredBodyBytes:
        headers?.["content-length"] &&
        /^[0-9]{1,15}$/.test(headers["content-length"]!)
          ? Number(headers["content-length"])
          : null,
      contentType:
        headers?.["content-type"]?.split(";")[0]?.slice(0, 128) ?? null,
      etagPresent: headers ? typeof headers.etag === "string" : null,
      expires: headers?.expires ?? null,
      compressionNegotiated:
        typeof request.headers === "function"
          ? compressionAccepted(request.headers()["accept-encoding"])
          : null,
    },
    true,
  );
}

function recordFailedNetworkRequest(
  request: Request,
  pageUrl: string,
  collector: NetworkObservationCollector,
): void {
  collector.recordFailure({
    pageUrl,
    resourceUrl: request.url(),
    resourceType: networkResourceType(request.resourceType()),
    failureCode: request.failure()?.errorText ?? null,
  });
}

function publicAuditNoNavigationResult(
  crawlCoverage: CrawlCoverageTracker,
  crawlOrigin: string,
): BrowserScanResult {
  return {
    pagesVisited: 0,
    observations: [],
    screenshot: null,
    scannerV2: {
      crawl: crawlCoverage.coverage(),
      network: new NetworkObservationCollector(crawlOrigin).snapshot(),
      performance: [],
      seo: { pages: [], signals: [] },
      completeness: {
        crawl: { status: "partial", linkExtractionFailureCount: 0 },
        network: { status: "unavailable", captureFailureCount: 0 },
        performance: {
          status: "unavailable",
          eligiblePageCount: 0,
          observedPageCount: 0,
          observerInstalled: false,
        },
        seo: {
          status: "unavailable",
          eligiblePageCount: 0,
          observedPageCount: 0,
        },
      },
    },
  };
}

export async function runBrowserScan(
  rawUrl: string,
  options: BrowserScanOptions = {},
): Promise<BrowserScanResult> {
  const resolver = options.resolver ?? defaultDnsResolver;
  const scanMode = options.scanMode ?? "verified_monitoring";
  const profile = resolveScanProfile(scanMode);
  const requestedMaxPages = boundedCrawlPages(
    options.maxPages,
    profile.budget.pages,
  );
  const requestedNavigationTimeoutMs = boundedNavigationTimeout(
    options.navigationTimeoutMs,
  );
  const maxPages = requestedMaxPages;
  const navigationTimeoutMs =
    scanMode === "public_audit"
      ? Math.min(requestedNavigationTimeoutMs, profile.navigationTimeoutMs)
      : requestedNavigationTimeoutMs;
  const scanTimeoutMs = boundedScanTimeout(
    options.scanTimeoutMs,
    profile.budget.maxDurationMs,
  );
  const scanDeadline = Date.now() + scanTimeoutMs;
  const politeness = new HostPolitenessGate({
    delayMs: options.crawlDelayMs ?? resolveCrawlDelayMs(),
    concurrency: resolveHostConcurrency(scanMode),
    deadline: scanDeadline,
  });
  const networkCaptureTimeoutMs = boundedNetworkCaptureTimeout(
    options.networkCaptureTimeoutMs,
  );
  const checkAccessibility = options.checkAccessibility ?? true;
  const captureScreenshot = options.captureScreenshot ?? false;
  const createSession = options.createSession ?? createIsolatedBrowserSession;
  const analyzeAccessibility =
    options.analyzeAccessibility ?? defaultAccessibilityAnalyzer;

  const initialTarget = await assertPublicHttpUrl(rawUrl, resolver);
  const initialCandidateResult = classifyCrawlCandidate(
    initialTarget.url.toString(),
    initialTarget.url.toString(),
    initialTarget.url.origin,
  );
  if (!initialCandidateResult.accepted) {
    throw new Error(
      "Initial browser target could not be prepared for crawling",
    );
  }
  const initialCandidate = initialCandidateResult.candidate;
  const crawlCoverage = new CrawlCoverageTracker(maxPages);
  let crawlOrigin = initialTarget.url.origin;
  let robotsPolicy: RobotsPolicy | null = null;
  let stopPublicCrawl = false;
  const robotsPolicies = new Map<string, RobotsPolicy>();
  const userAgent = browserUserAgent();
  const robotsLoader: PublicRobotsLoader =
    options.loadRobotsPolicy ??
    (process.env.VITEST === "true" && scanMode !== "public_audit"
      ? async () => ({
          policy: { rules: [], sitemaps: [], crawlDelayMs: null },
          unavailable: false,
        })
      : (origin, deadline, requestedUserAgent) =>
          loadPublicRobotsPolicy(
            origin,
            deadline,
            requestedUserAgent,
            resolver,
          ));

  const robots = await robotsLoader(crawlOrigin, scanDeadline, userAgent);
  if (scanMode === "public_audit") {
    if (robots.unavailable || !robots.policy) {
      crawlCoverage.discover(initialCandidate, null);
      crawlCoverage.markRobotsPolicyUnavailable();
      return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
    }
    robotsPolicy = robots.policy;
    robotsPolicies.set(crawlOrigin, robots.policy);
    if (!isRobotsPathAllowed(robots.policy, initialTarget.url)) {
      crawlCoverage.markRobotsDisallowed(initialCandidate, null);
      return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
    }
  } else if (robots.policy && !robots.unavailable) {
    robotsPolicy = robots.policy;
    robotsPolicies.set(crawlOrigin, robots.policy);
    if (!isRobotsPathAllowed(robots.policy, initialTarget.url)) {
      crawlCoverage.markRobotsDisallowed(initialCandidate, null);
      crawlCoverage.discover(initialCandidate, null);
      return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
    }
  }
  if (robotsPolicy?.crawlDelayMs) {
    politeness.setDelayMs(robotsPolicy.crawlDelayMs);
  }
  crawlCoverage.discover(initialCandidate, null);

  const sitemapLoader =
    options.loadSitemapUrls ??
    (process.env.VITEST === "true"
      ? async () => []
      : (origin, robotsSitemaps, deadline, requestedUserAgent) =>
          loadSitemapPageUrls(
            origin,
            robotsSitemaps,
            deadline,
            requestedUserAgent,
            resolver,
          ));
  const sitemapPageUrls = await sitemapLoader(
    crawlOrigin,
    robotsPolicy?.sitemaps ?? robots.policy?.sitemaps ?? [],
    scanDeadline,
    userAgent,
  ).catch((error) => {
    if (isScanDeadlineError(error) || Date.now() >= scanDeadline) {
      crawlCoverage.markTimeBudgetExceeded();
      return [] as string[];
    }
    return [] as string[];
  });

  let publicDocumentPolicyBlocked = false;
  const blockPublicDocument = (): false => {
    publicDocumentPolicyBlocked = true;
    return false;
  };

  const requestPolicy =
    scanMode === "public_audit"
      ? async (request: BrowserRequestPolicyInput): Promise<boolean> => {
          if (
            !request.isNavigationRequest ||
            request.resourceType !== "document"
          ) {
            return true;
          }

          let targetUrl: URL;
          try {
            targetUrl = new URL(request.url);
          } catch {
            return blockPublicDocument();
          }
          if (!["http:", "https:"].includes(targetUrl.protocol)) {
            return blockPublicDocument();
          }

          if (request.redirectedFromUrl) {
            let fromUrl: URL;
            try {
              fromUrl = new URL(request.redirectedFromUrl);
            } catch {
              return blockPublicDocument();
            }
            if (
              !robotsPolicies.has(fromUrl.origin) ||
              !isSafePublicAuditRedirect(fromUrl, targetUrl)
            ) {
              return blockPublicDocument();
            }
          } else if (
            targetUrl.origin !== crawlOrigin &&
            targetUrl.origin !== initialTarget.url.origin
          ) {
            return blockPublicDocument();
          }

          let policy = robotsPolicies.get(targetUrl.origin);
          if (!policy) {
            const robots = await robotsLoader(
              targetUrl.origin,
              scanDeadline,
              userAgent,
            );
            if (robots.unavailable || !robots.policy) {
              crawlCoverage.markRobotsPolicyUnavailable();
              stopPublicCrawl = true;
              return blockPublicDocument();
            }
            policy = robots.policy;
            robotsPolicies.set(targetUrl.origin, policy);
          }

          const allowed = isRobotsPathAllowed(policy, targetUrl);
          if (!allowed) {
            crawlCoverage.markRobotsRestricted();
            return blockPublicDocument();
          }
          return true;
        }
      : undefined;

  const session = await createSession({
    resolver,
    scanMode,
    maxPages: 1,
    navigationTimeoutMs,
    ...(requestPolicy ? { requestPolicy } : {}),
  });

  let documentSizeGuard: DocumentSizeGuard = {
    exceeded: () => false,
    receivedBytes: () => 0,
    beginNavigation: () => 0,
    waitUntilExceeded: () => new Promise(() => undefined),
    close: async () => undefined,
  };
  try {
    const page = await session.context.newPage();
    documentSizeGuard = await watchMainDocumentSize(page);
    const pending: CrawlTarget[] = [
      {
        candidate: initialCandidate,
        sourcePageUrl: null,
        depth: 0,
        fromSitemap: false,
      },
    ];
    for (const sitemapUrl of sitemapPageUrls) {
      const sitemapCandidate = classifyCrawlCandidate(
        sitemapUrl,
        initialCandidate.navigationUrl,
        crawlOrigin,
      );
      if (!sitemapCandidate.accepted) {
        if (!sitemapCandidate.accepted) {
          crawlCoverage.ignore(sitemapCandidate, initialCandidate.displayUrl);
        }
        continue;
      }
      if (
        robotsPolicy &&
        !isRobotsPathAllowed(
          robotsPolicy,
          new URL(sitemapCandidate.candidate.navigationUrl),
        )
      ) {
        crawlCoverage.markRobotsDisallowed(
          sitemapCandidate.candidate,
          initialCandidate.displayUrl,
        );
        continue;
      }
      if (
        visitKey(sitemapCandidate.candidate.navigationUrl) ===
        visitKey(initialCandidate.navigationUrl)
      ) {
        continue;
      }
      crawlCoverage.discover(
        sitemapCandidate.candidate,
        initialCandidate.displayUrl,
      );
      pending.push({
        candidate: sitemapCandidate.candidate,
        sourcePageUrl: initialCandidate.displayUrl,
        depth: crawlPathDepth(sitemapCandidate.candidate.navigationUrl),
        fromSitemap: true,
      });
    }
    sortCrawlQueue(pending);
    const seen = new Set<string>();
    let timeBudgetReached = false;
    const observations: BrowserPageObservation[] = [];
    const networkCollector = new NetworkObservationCollector(crawlOrigin);
    const pendingNetworkCaptures = new Set<Promise<void>>();
    const labSnapshots: Array<{
      url: string;
      snapshot: BrowserLabRuntimeSnapshot;
    }> = [];
    const seoPages: SeoPageObservation[] = [];
    const javascriptErrorsByUrl = new Map<string, number>();
    let screenshot: BrowserScreenshot | null = null;
    let activePageUrl = initialCandidate.navigationUrl;
    let networkCaptureFailureCount = 0;
    let linkExtractionFailureCount = 0;
    let analyzedSameOriginPageCount = 0;
    let performanceEligiblePageCount = 0;
    let seoEligiblePageCount = 0;

    const performanceObserverInstalled = await installLabPerformanceObserver(
      page,
    ).catch(() => false);

    page.on("pageerror", (error) => {
      try {
        const pageUrl = reportSafeUrl(activePageUrl);
        javascriptErrorsByUrl.set(
          pageUrl,
          (javascriptErrorsByUrl.get(pageUrl) ?? 0) + 1,
        );
        networkCollector.recordJavascriptError(activePageUrl, error.message);
      } catch {
        // A transient non-HTTP document is intentionally not reported.
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        networkCollector.recordConsoleError(activePageUrl, message.text());
      }
    });
    page.on("response", (response) => {
      if (!networkCollector.reserveResponseCapture()) {
        return;
      }
      trackPromise(
        pendingNetworkCaptures,
        withinTimeout(
          recordNetworkResponse(response, activePageUrl, networkCollector),
          networkCaptureTimeoutMs,
          "Network metadata capture timed out",
        ),
        () => {
          networkCaptureFailureCount += 1;
        },
      );
    });
    page.on("requestfailed", (request) => {
      recordFailedNetworkRequest(request, activePageUrl, networkCollector);
    });

    try {
      while (pending.length > 0 && observations.length < maxPages) {
        if (Date.now() >= scanDeadline) {
          timeBudgetReached = true;
          crawlCoverage.markTimeBudgetExceeded();
          break;
        }
        const target = pending.shift();
        if (!target || seen.has(visitKey(target.candidate.navigationUrl))) {
          continue;
        }
        seen.add(visitKey(target.candidate.navigationUrl));
        activePageUrl = target.candidate.navigationUrl;
        let response;
        try {
          response = await politeness.schedule(
            new URL(target.candidate.navigationUrl).hostname,
            async () => {
              let lastError: unknown;
              for (let attempt = 0; attempt <= 2; attempt += 1) {
                const navigationGeneration =
                  documentSizeGuard.beginNavigation();
                try {
                  const navigation = await Promise.race([
                    page.goto(target.candidate.navigationUrl, {
                      waitUntil: "domcontentloaded",
                      timeout: Math.min(
                        navigationTimeoutMs,
                        remainingScanTime(scanDeadline),
                      ),
                    }),
                    documentSizeGuard
                      .waitUntilExceeded(navigationGeneration)
                      .then(() => {
                        throw new DocumentTooLargeError();
                      }),
                  ]);
                  if (documentSizeGuard.exceeded()) {
                    throw new DocumentTooLargeError();
                  }
                  const status = navigation?.status() ?? 0;
                  if (isRetryableStatus(status) && attempt < 2) {
                    const retryAfter = parseRetryAfterMs(
                      navigation && typeof navigation.headers === "function"
                        ? (navigation.headers()["retry-after"] ?? null)
                        : null,
                    );
                    await sleepCappedByDeadline(
                      retryBackoffMs(attempt, retryAfter),
                      scanDeadline,
                    );
                    continue;
                  }
                  return navigation;
                } catch (error) {
                  lastError = error;
                  if (
                    isDocumentTooLargeError(error) ||
                    documentSizeGuard.exceeded()
                  ) {
                    throw new DocumentTooLargeError();
                  }
                  if (attempt >= 2 || !isTimeoutError(error)) {
                    throw error;
                  }
                }
              }
              throw lastError ?? new Error("Browser navigation failed");
            },
          );
        } catch (error) {
          if (isScanDeadlineError(error) || Date.now() >= scanDeadline) {
            timeBudgetReached = true;
            crawlCoverage.markTimeBudgetExceeded();
            break;
          }
          const tooLargeAbort =
            isDocumentTooLargeError(error) || documentSizeGuard.exceeded();
          if (tooLargeAbort) {
            const failedUrl = reportSafeUrl(target.candidate.navigationUrl);
            observations.push({
              url: failedUrl,
              sourcePageUrl: target.sourcePageUrl,
              statusCode: null,
              navigationFailed: false,
              javascriptErrorCount: 0,
              accessibilityViolations: [],
            });
            crawlCoverage.markVisited(target.candidate, {
              finalUrl: target.candidate.navigationUrl,
              statusCode: null,
              navigationFailed: false,
              failureReason: "too-large",
            });
            if (!target.sourcePageUrl) {
              crawlCoverage.markStartDocumentTooLarge();
              break;
            }
            continue;
          }
          if (!target.sourcePageUrl) {
            if (scanMode === "public_audit" && publicDocumentPolicyBlocked) {
              return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
            }
            throw new Error("Initial browser navigation failed");
          }

          observations.push({
            url: reportSafeUrl(target.candidate.navigationUrl),
            sourcePageUrl: target.sourcePageUrl,
            statusCode: null,
            navigationFailed: true,
            javascriptErrorCount: 0,
            accessibilityViolations: [],
          });
          crawlCoverage.markVisited(target.candidate, {
            finalUrl: target.candidate.navigationUrl,
            statusCode: null,
            navigationFailed: true,
            failureReason: classifyPageFailure({
              navigationFailed: true,
              statusCode: null,
              timedOut: isTimeoutError(error),
            }),
          });
          continue;
        }

        const validatedFinal = await assertPublicHttpUrl(page.url(), resolver);
        const finalUrl = validatedFinal.url.toString();
        seen.add(visitKey(finalUrl));
        const reportUrl = reportSafeUrl(finalUrl);
        const statusCode = response?.status() ?? null;

        activePageUrl = finalUrl;
        if (
          validatedFinal.url.origin !== crawlOrigin &&
          !robotsPolicies.has(validatedFinal.url.origin)
        ) {
          const redirectedPolicy = await robotsLoader(
            validatedFinal.url.origin,
            scanDeadline,
            userAgent,
          );
          if (redirectedPolicy.policy && !redirectedPolicy.unavailable) {
            robotsPolicies.set(
              validatedFinal.url.origin,
              redirectedPolicy.policy,
            );
          } else if (scanMode === "public_audit") {
            crawlCoverage.markRobotsPolicyUnavailable();
            stopPublicCrawl = true;
          }
        }
        const robotsForFinal =
          robotsPolicies.get(validatedFinal.url.origin) ?? robotsPolicy;
        if (
          robotsForFinal &&
          !isRobotsPathAllowed(robotsForFinal, validatedFinal.url)
        ) {
          crawlCoverage.markRobotsDisallowed(target.candidate, reportUrl);
          crawlCoverage.markVisited(target.candidate, {
            finalUrl,
            statusCode,
            navigationFailed: false,
            failureReason: "robots-blocked",
          });
          if (!target.sourcePageUrl && scanMode === "public_audit") {
            return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
          }
          continue;
        }
        if (
          !target.sourcePageUrl &&
          validatedFinal.url.origin !== crawlOrigin
        ) {
          const canonicalRedirectAllowed =
            scanMode === "public_audit"
              ? isSafePublicAuditRedirect(initialTarget.url, validatedFinal.url)
              : isAllowedCanonicalOriginShift(
                  initialTarget.url.toString(),
                  validatedFinal.url.toString(),
                );
          if (scanMode === "public_audit" && !canonicalRedirectAllowed) {
            return publicAuditNoNavigationResult(crawlCoverage, crawlOrigin);
          }
          if (canonicalRedirectAllowed) {
            crawlOrigin = validatedFinal.url.origin;
            networkCollector.setFirstPartyOrigin(crawlOrigin);
            robotsPolicy = robotsPolicies.get(crawlOrigin) ?? robotsPolicy;
            if (scanMode === "public_audit" && !robotsPolicy) {
              crawlCoverage.markRobotsPolicyUnavailable();
              stopPublicCrawl = true;
            }
          }
        }
        const sameOrigin = validatedFinal.url.origin === crawlOrigin;
        const responseHeaders =
          response && typeof response.headers === "function"
            ? response.headers()
            : {};
        const contentLengthHeader = responseHeaders["content-length"];
        const declaredBytes = contentLengthHeader
          ? Number(contentLengthHeader)
          : null;
        const streamedBytes = await withinTimeout(
          measureDocumentBytes(response),
          remainingScanTime(scanDeadline),
          "Browser scan deadline exceeded",
        );
        const tooLarge =
          documentSizeGuard.exceeded() ||
          documentSizeGuard.receivedBytes() > DEFAULT_MAX_DOCUMENT_BYTES ||
          (declaredBytes !== null &&
            Number.isFinite(declaredBytes) &&
            declaredBytes > DEFAULT_MAX_DOCUMENT_BYTES) ||
          (streamedBytes !== null &&
            streamedBytes > DEFAULT_MAX_DOCUMENT_BYTES);
        const healthyDocument =
          (statusCode === null || statusCode < 400) && !tooLarge;

        if (sameOrigin && healthyDocument) {
          await page.waitForTimeout(100);
        }

        if (captureScreenshot && !screenshot && sameOrigin && healthyDocument) {
          screenshot = await capturePrimaryScreenshot(page);
        }

        const accessibilityViolations =
          sameOrigin && healthyDocument && checkAccessibility
            ? await withinTimeout(
                analyzeAccessibility(page),
                remainingScanTime(scanDeadline),
                "Browser scan deadline exceeded",
              )
            : [];

        observations.push({
          url: reportUrl,
          sourcePageUrl: target.sourcePageUrl,
          statusCode,
          navigationFailed: false,
          javascriptErrorCount: sameOrigin
            ? (javascriptErrorsByUrl.get(reportUrl) ?? 0)
            : 0,
          accessibilityViolations,
        });
        crawlCoverage.markVisited(target.candidate, {
          finalUrl,
          statusCode,
          navigationFailed: false,
          failureReason: classifyPageFailure({
            navigationFailed: false,
            statusCode,
            tooLarge,
          }),
        });

        if (sameOrigin && healthyDocument) {
          analyzedSameOriginPageCount += 1;
          performanceEligiblePageCount += 1;
          seoEligiblePageCount += 1;
          const [labSnapshot, seoFacts] = await withinTimeout(
            Promise.all([
              readLabPerformanceSnapshot(page),
              extractSeoDocumentFacts(page),
            ]),
            remainingScanTime(scanDeadline),
            "Browser scan deadline exceeded",
          );
          if (labSnapshot) {
            labSnapshots.push({ url: finalUrl, snapshot: labSnapshot });
          }
          if (seoFacts) {
            const headerRobots = responseRobotsDirectives(response ?? null);
            const seoPage = analyzeSeoPage({
              url: finalUrl,
              statusCode,
              facts: {
                ...seoFacts,
                robots: [...seoFacts.robots, ...headerRobots.values],
                contentTruncated:
                  seoFacts.contentTruncated || headerRobots.truncated,
              },
            });
            if (seoPage) {
              seoPages.push(seoPage);
            }
          }
        }

        if (
          !crawlOrigin ||
          !sameOrigin ||
          !healthyDocument ||
          observations.length >= maxPages
        ) {
          continue;
        }

        let hrefs: string[];
        try {
          hrefs = await withinTimeout(
            extractPageHrefs(page),
            remainingScanTime(scanDeadline),
            "Browser scan deadline exceeded",
          );
        } catch {
          linkExtractionFailureCount += 1;
          continue;
        }
        for (const href of hrefs) {
          const candidateResult = classifyCrawlCandidate(
            href,
            finalUrl,
            crawlOrigin,
          );
          if (!candidateResult.accepted) {
            crawlCoverage.ignore(candidateResult, reportUrl);
            continue;
          }
          const candidate = candidateResult.candidate;
          const candidateUrl = new URL(candidate.navigationUrl);
          const candidateRobots =
            robotsPolicies.get(candidateUrl.origin) ?? robotsPolicy;
          if (
            (scanMode === "public_audit" || candidateRobots) &&
            (stopPublicCrawl ||
              !candidateRobots ||
              !isRobotsPathAllowed(candidateRobots, candidateUrl))
          ) {
            if (candidateRobots && !stopPublicCrawl) {
              crawlCoverage.markRobotsDisallowed(candidate, reportUrl);
            }
            continue;
          }
          if (
            seen.has(visitKey(candidate.navigationUrl)) ||
            pending.some(
              (pendingTarget) =>
                visitKey(pendingTarget.candidate.navigationUrl) ===
                visitKey(candidate.navigationUrl),
            )
          ) {
            crawlCoverage.discover(candidate, reportUrl);
            continue;
          }

          if (observations.length + pending.length >= maxPages) {
            crawlCoverage.markBudgetExceeded(candidate, reportUrl);
            continue;
          }

          crawlCoverage.discover(candidate, reportUrl);
          pending.push({
            candidate,
            sourcePageUrl: reportUrl,
            depth: target.depth + 1,
            fromSitemap: false,
          });
          sortCrawlQueue(pending);
        }
      }

      if (timeBudgetReached || Date.now() >= scanDeadline) {
        timeBudgetReached = true;
        crawlCoverage.markTimeBudgetExceeded();
      } else if (observations.length >= maxPages || pending.length > 0) {
        crawlCoverage.markRemainingBudgetExceeded();
      }
      if (pendingNetworkCaptures.size > 0 && Date.now() < scanDeadline) {
        await withinTimeout(
          Promise.all([...pendingNetworkCaptures]),
          Math.min(
            networkCaptureTimeoutMs + 100,
            Math.max(1, scanDeadline - Date.now()),
          ),
          "Pending network metadata collection timed out",
        ).catch(() => {
          networkCaptureFailureCount += pendingNetworkCaptures.size;
        });
      }
      const requestBudgetExhausted =
        scanMode === "public_audit" &&
        (session.requestBudget?.().exhausted ?? false);
      const crawl = crawlCoverage.coverage();
      crawlLogger.info(
        {
          scanMode,
          durationMs: crawl.durationMs,
          pagesVisited: observations.length,
          discoveredUrlCount: crawl.discoveredUrlCount,
          robotsRestricted: crawl.robotsRestricted,
          budgetReached: crawl.budgetReached,
        },
        "browser crawl completed",
      );
      const network = networkCollector.snapshot();
      const performance = labSnapshots.flatMap(({ url, snapshot }) => {
        const observedUrl = observeUrl(url);
        if (!observedUrl) {
          return [];
        }
        const observation = createLabPerformanceObservation({
          url,
          context: {
            viewport: pageViewport(page),
            userAgent: snapshot.userAgent,
            measuredAt: new Date().toISOString(),
            scanProfile: { maxPages, navigationTimeoutMs },
            cacheState: "unknown",
            engineVersion: snapshot.details
              ? "scanner-v2-browser-2"
              : "scanner-v2-browser-1",
          },
          timing: snapshot.timing,
          snapshot,
          collectionLimited: network.collection.truncated,
          failedResources: network.failedRequests.filter(
            (r) => r.pageUrl === observedUrl.displayUrl,
          ),
          resources: network.resources.filter(
            (resource) => resource.pageUrl === observedUrl.displayUrl,
          ),
        });
        return observation ? [observation] : [];
      });
      const seoSignals = [
        ...seoPages.flatMap((pageObservation) => pageObservation.signals),
        ...findDuplicateSeoTitles(seoPages),
      ];
      const performanceStatus = analyzerStatus(
        performanceEligiblePageCount,
        performance.length,
      );
      const seoStatus = analyzerStatus(seoEligiblePageCount, seoPages.length);
      const seoAnalysisStatus =
        seoStatus === "complete" &&
        seoPages.some((page) => page.contentTruncated)
          ? "partial"
          : seoStatus;

      return {
        pagesVisited: observations.length,
        observations,
        screenshot,
        scannerV2: {
          crawl,
          network,
          performance,
          seo: { pages: seoPages, signals: seoSignals },
          completeness: {
            crawl: {
              status: crawl.startDocumentTooLarge
                ? "partial"
                : analyzedSameOriginPageCount === 0
                  ? "unavailable"
                  : linkExtractionFailureCount > 0 ||
                      crawl.budgetReached ||
                      crawl.robotsRestricted ||
                      crawl.robotsPolicyUnavailable ||
                      crawl.timeBudgetReached ||
                      requestBudgetExhausted
                    ? "partial"
                    : "complete",
              linkExtractionFailureCount,
            },
            network: {
              status:
                analyzedSameOriginPageCount === 0
                  ? "unavailable"
                  : networkCaptureFailureCount > 0 ||
                      network.collection.truncated ||
                      requestBudgetExhausted
                    ? "partial"
                    : "complete",
              captureFailureCount: networkCaptureFailureCount,
            },
            performance: {
              status:
                performanceStatus === "complete" &&
                (!performanceObserverInstalled ||
                  networkCaptureFailureCount > 0 ||
                  network.collection.truncated ||
                  requestBudgetExhausted ||
                  performance.some(
                    (p) =>
                      p.measurement && p.measurement.coverage !== "observed",
                  ))
                  ? "partial"
                  : performanceStatus,
              eligiblePageCount: performanceEligiblePageCount,
              observedPageCount: performance.length,
              observerInstalled: performanceObserverInstalled,
            },
            seo: {
              status: seoAnalysisStatus,
              eligiblePageCount: seoEligiblePageCount,
              observedPageCount: seoPages.length,
            },
          },
        },
      };
    } catch (error) {
      if (!isScanDeadlineError(error)) {
        throw error;
      }
      crawlCoverage.markTimeBudgetExceeded();
      const crawl = crawlCoverage.coverage();
      return {
        pagesVisited: observations.length,
        observations,
        screenshot,
        scannerV2: {
          crawl,
          network: networkCollector.snapshot(),
          performance: [],
          seo: { pages: seoPages, signals: [] },
          completeness: {
            crawl: { status: "partial", linkExtractionFailureCount },
            network: {
              status: "partial",
              captureFailureCount: networkCaptureFailureCount,
            },
            performance: {
              status: "partial",
              eligiblePageCount: performanceEligiblePageCount,
              observedPageCount: 0,
              observerInstalled: performanceObserverInstalled,
            },
            seo: {
              status: "partial",
              eligiblePageCount: seoEligiblePageCount,
              observedPageCount: seoPages.length,
            },
          },
        },
      };
    }
  } finally {
    await documentSizeGuard.close();
    await session.close();
  }
}
