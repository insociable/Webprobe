import pino from "pino";
import {
  ScanJobSchema,
  ScanResultSchema,
  type ScanJob,
  type ScanResult,
} from "@agency-saas/contracts";
import { generateBrowserFindings } from "./browser-findings.js";
import {
  runBrowserScan as defaultRunBrowserScan,
  type BrowserScanResult,
} from "./browser-scan.js";
import { generateHttpProbeFindings } from "./findings.js";
import {
  probeHttpTarget as defaultProbeHttpTarget,
  type HttpProbeResult,
} from "./http-probe.js";
import { persistPrimaryScreenshot as defaultPersistPrimaryScreenshot } from "./scan-artifacts.js";
import { resolveLegacyBrowserOptions } from "./scan-engine/profiles.js";
import {
  generateScannerV2Findings,
  summarizeScannerV2,
  type ScannerV2PersistentSummary,
} from "./scanner-v2/findings.js";
import {
  markScanRunning,
  persistScanCompletion,
  persistScanFailureForJob,
  validateScanContext,
} from "./scan-persistence.js";
import { detectTechnologyInventory } from "./technology-inventory.js";
import { detectThirdPartyServices } from "./third-party-detection.js";
import { ensureSiteOwnershipProof } from "./site-ownership.js";
import { reconcileScanVulnerabilities } from "./vulnerability-correlation.js";

const vulnerabilityLogger = pino({ name: "scanner-vulnerability-enrichment" });
const artifactLogger = pino({ name: "scanner-artifacts" });
const scanLogger = pino({ name: "scanner-metrics" });

export type ScanExecutionResult = ScanResult & {
  http: HttpProbeResult;
  screenshotStored: boolean;
  scannerV2: ScannerV2PersistentSummary | null;
};

export type ScanProcessorDependencies = {
  probeHttpTarget?: typeof defaultProbeHttpTarget;
  runBrowserScan?: typeof defaultRunBrowserScan;
  persistPrimaryScreenshot?: typeof defaultPersistPrimaryScreenshot;
};

function isHtmlDocument(
  probe: Extract<HttpProbeResult, { ok: true }>,
): boolean {
  const contentType = probe.headers["content-type"]?.toLowerCase();
  return (
    probe.statusCode < 400 &&
    (contentType?.includes("text/html") === true ||
      contentType?.includes("application/xhtml+xml") === true)
  );
}

export async function processScanJobAttempt(
  jobData: ScanJob | unknown,
  dependencies: ScanProcessorDependencies = {},
): Promise<ScanExecutionResult> {
  const payload = ScanJobSchema.parse(jobData);
  const context = await validateScanContext(payload);
  if (context.scanMode === "verified_deep_audit") {
    // Deep jobs stay closed until the guarded transport and check pipeline are wired.
    throw new Error("Verified Deep Audit engine is not available yet");
  }
  const probeHttpTarget =
    dependencies.probeHttpTarget ?? defaultProbeHttpTarget;
  const runBrowserScan = dependencies.runBrowserScan ?? defaultRunBrowserScan;
  const persistPrimaryScreenshot =
    dependencies.persistPrimaryScreenshot ?? defaultPersistPrimaryScreenshot;

  await markScanRunning(context);
  if (context.scanMode === "verified_monitoring") {
    // Renew an expired proof when its retained TXT still matches. A DNS
    // outage denies this run without revoking the stored proof.
    await ensureSiteOwnershipProof({
      organizationId: context.organizationId,
      siteId: context.siteId,
    });
  }

  const scanStartedAt = Date.now();
  const httpProbe = await probeHttpTarget(context.targetUrl);
  const httpFindings = generateHttpProbeFindings(httpProbe, context.targetUrl);
  let browserScan: BrowserScanResult | null = null;

  if (httpProbe.ok && isHtmlDocument(httpProbe)) {
    browserScan = await runBrowserScan(
      context.targetUrl,
      resolveLegacyBrowserOptions(context.scanMode, payload.profile),
    );
  }

  const generatedFindings = [
    ...new Map(
      [
        ...httpFindings,
        ...(browserScan
          ? [
              ...generateBrowserFindings(browserScan.observations),
              ...(browserScan.scannerV2
                ? generateScannerV2Findings(browserScan.scannerV2)
                : []),
            ]
          : []),
      ].map((finding) => [finding.fingerprint, finding]),
    ).values(),
  ];
  const completedAt = new Date();

  const result = ScanResultSchema.parse({
    scanId: context.scanId,
    startedAt: context.startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    status: "completed",
    pagesVisited: browserScan?.pagesVisited ?? (httpProbe.ok ? 1 : 0),
    findings: generatedFindings.map((item) => ({
      category: item.category,
      severity: item.severity,
      code: item.code,
      title: item.title,
      pageUrl: item.pageUrl,
      evidence: item.evidence,
    })),
  });

  const scannerV2Summary = browserScan?.scannerV2
    ? summarizeScannerV2(browserScan.scannerV2)
    : null;
  const technologies = httpProbe.ok
    ? detectTechnologyInventory({
        headers: httpProbe.headers,
        browser: browserScan
          ? {
              resources: browserScan.scannerV2.network.resources.map(
                (resource) => resource.resourceUrl,
              ),
            }
          : null,
      })
    : [];

  const thirdParties = httpProbe.ok
    ? detectThirdPartyServices({
        headers: httpProbe.headers,
        resources:
          browserScan?.scannerV2.network.resources
            .filter((item) => item.statusCode >= 200 && item.statusCode < 400)
            .map((item) => item.resourceUrl) ?? [],
      })
    : [];

  await persistScanCompletion(
    context,
    result,
    httpProbe,
    generatedFindings,
    scannerV2Summary,
    technologies,
    thirdParties,
  );

  try {
    await reconcileScanVulnerabilities(context.scanId);
  } catch (error) {
    vulnerabilityLogger.warn(
      {
        scanId: context.scanId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "vulnerability correlation failed after completed scan",
    );
  }

  let screenshotStored = false;
  if (payload.profile.captureScreenshots && browserScan?.screenshot) {
    try {
      screenshotStored = await persistPrimaryScreenshot({
        organizationId: context.organizationId,
        siteId: context.siteId,
        scanId: context.scanId,
        screenshot: browserScan.screenshot,
      });
    } catch (error) {
      artifactLogger.warn(
        {
          scanId: context.scanId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "primary screenshot persistence failed",
      );
      screenshotStored = false;
    }
  }

  scanLogger.info(
    {
      scanId: context.scanId,
      scanMode: context.scanMode,
      durationMs: Date.now() - scanStartedAt,
      pagesVisited: result.pagesVisited,
      discoveredUrlCount: browserScan?.scannerV2.crawl.discoveredUrlCount ?? 0,
      findingCount: generatedFindings.length,
    },
    "scan metrics",
  );

  return {
    ...result,
    http: httpProbe,
    screenshotStored,
    scannerV2: scannerV2Summary,
  };
}

export async function processScanJob(
  jobData: ScanJob | unknown,
  dependencies: ScanProcessorDependencies = {},
): Promise<ScanExecutionResult> {
  const payload = ScanJobSchema.parse(jobData);

  try {
    return await processScanJobAttempt(payload, dependencies);
  } catch (error) {
    try {
      await persistScanFailureForJob(payload, error);
    } catch {
      // Keep the original worker error as the failure cause.
    }
    throw error;
  }
}
