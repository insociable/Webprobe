import { resolvePageCap } from "../crawler/config.js";
import type { ScanMode, ScanProfile } from "./types.js";

const profiles: Record<ScanMode, ScanProfile> = {
  public_audit: {
    mode: "public_audit",
    budget: {
      httpRequests: 350,
      pages: 25,
      bytesTransferred: 35_000_000,
      dnsQueries: 350,
      tlsHandshakes: 350,
      activeSafeChecks: 0,
      maxRequestsPerHostname: 140,
      maxDurationMs: 180_000,
    },
    requestTimeoutMs: 10_000,
    navigationTimeoutMs: 20_000,
    maxRedirects: 5,
    concurrency: 1,
    allowedChecks: ["v2-http", "v2-browser"],
    allowActiveSafe: false,
  },
  verified_monitoring: {
    mode: "verified_monitoring",
    budget: {
      httpRequests: 1_000,
      pages: 40,
      bytesTransferred: 80_000_000,
      dnsQueries: 1_000,
      tlsHandshakes: 1_000,
      activeSafeChecks: 0,
      maxRequestsPerHostname: 1_000,
      maxDurationMs: 300_000,
    },
    requestTimeoutMs: 10_000,
    navigationTimeoutMs: 60_000,
    maxRedirects: 5,
    concurrency: 1,
    allowedChecks: ["v2-http", "v2-browser"],
    allowActiveSafe: false,
  },
  verified_deep_audit: {
    mode: "verified_deep_audit",
    budget: {
      httpRequests: 900,
      pages: 60,
      bytesTransferred: 120_000_000,
      dnsQueries: 900,
      tlsHandshakes: 900,
      activeSafeChecks: 10,
      maxRequestsPerHostname: 450,
      maxDurationMs: 420_000,
    },
    requestTimeoutMs: 15_000,
    navigationTimeoutMs: 30_000,
    maxRedirects: 5,
    concurrency: 2,
    allowedChecks: [],
    allowActiveSafe: true,
  },
};

for (const profile of Object.values(profiles)) {
  Object.freeze(profile.budget);
  Object.freeze(profile.allowedChecks);
  Object.freeze(profile);
}

export function resolveScanProfile(mode: ScanMode): ScanProfile {
  const profile = profiles[mode];
  if (!profile) throw new Error("Unknown scan mode");
  const pages = resolvePageCap(mode);
  if (pages === profile.budget.pages) return profile;
  return Object.freeze({
    ...profile,
    budget: Object.freeze({ ...profile.budget, pages }),
  });
}

export function resolveLegacyBrowserOptions(
  mode: "public_audit" | "verified_monitoring",
  requested: {
    maxPages: number;
    navigationTimeoutMs: number;
    checkAccessibility: boolean;
    captureScreenshots: boolean;
  },
) {
  const profile = resolveScanProfile(mode);
  return {
    scanMode: mode,
    maxPages: Math.min(requested.maxPages, profile.budget.pages),
    navigationTimeoutMs: Math.min(
      requested.navigationTimeoutMs,
      profile.navigationTimeoutMs,
    ),
    checkAccessibility: requested.checkAccessibility,
    captureScreenshot: requested.captureScreenshots,
  } as const;
}
