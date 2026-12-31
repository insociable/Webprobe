import type { ScanMode } from "../scan-engine/types.js";

export const DEFAULT_PAGE_CAPS: Record<ScanMode, number> = {
  public_audit: 25,
  verified_monitoring: 40,
  verified_deep_audit: 60,
};

export const DEFAULT_CRAWL_DELAY_MS = 750;
export const MIN_CRAWL_DELAY_MS = 0;
export const MAX_CRAWL_DELAY_MS = 10_000;
export const MAX_ROBOTS_CRAWL_DELAY_MS = 10_000;
export const DEFAULT_HOST_CONCURRENCY = 1;
export const MAX_HOST_CONCURRENCY = 2;
export const DEFAULT_MAX_RETRIES = 2;
export const MAX_RETRY_AFTER_MS = 10_000;
export const DEFAULT_MAX_DOCUMENT_BYTES = 2_000_000;
export const DEFAULT_MAX_SITEMAP_BYTES = 1_048_576;
export const DEFAULT_MAX_SITEMAP_URLS = 500;
export const DEFAULT_MAX_SITEMAP_DOCUMENTS = 12;
export const DEFAULT_MAX_SITEMAP_DEPTH = 2;

const PAGE_CAP_ENV: Record<ScanMode, string> = {
  public_audit: "WEBPROBE_MAX_PAGES_PUBLIC_AUDIT",
  verified_monitoring: "WEBPROBE_MAX_PAGES_VERIFIED_MONITORING",
  verified_deep_audit: "WEBPROBE_MAX_PAGES_DEEP_AUDIT",
};

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function resolvePageCap(
  mode: ScanMode,
  env: NodeJS.ProcessEnv = process.env,
): number {
  return parseBoundedInt(
    env[PAGE_CAP_ENV[mode]],
    DEFAULT_PAGE_CAPS[mode],
    1,
    100,
  );
}

export function resolveCrawlDelayMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (env.VITEST === "true" && env.WEBPROBE_CRAWL_DELAY_MS === undefined) {
    return 0;
  }
  return parseBoundedInt(
    env.WEBPROBE_CRAWL_DELAY_MS,
    DEFAULT_CRAWL_DELAY_MS,
    MIN_CRAWL_DELAY_MS,
    MAX_CRAWL_DELAY_MS,
  );
}

export function resolveHostConcurrency(
  mode: ScanMode,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const fallback =
    mode === "verified_deep_audit" ? 2 : DEFAULT_HOST_CONCURRENCY;
  return parseBoundedInt(
    env.WEBPROBE_HOST_CONCURRENCY,
    fallback,
    1,
    MAX_HOST_CONCURRENCY,
  );
}

export function capRobotsCrawlDelayMs(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(MAX_ROBOTS_CRAWL_DELAY_MS, Math.round(seconds * 1_000));
}
