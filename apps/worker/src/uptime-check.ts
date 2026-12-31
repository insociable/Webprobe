import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { performance } from "node:perf_hooks";
import type { TLSSocket } from "node:tls";
import {
  UPTIME_CHECK_TIMEOUT_MS,
  UPTIME_MAX_BODY_BYTES,
} from "@agency-saas/contracts";
import {
  assertPublicHttpUrl,
  defaultDnsResolver,
  UnsafeTargetError,
  type DnsResolver,
} from "@agency-saas/security";
import { crawlerUserAgent } from "./crawler/identity.js";
import { sharedHostPoliteness } from "./crawler/politeness.js";

export type UptimeCheckSuccess = {
  ok: true;
  statusCode: number;
  durationMs: number;
  tlsDaysRemaining: number | null;
  finalUrl: string;
};

export type UptimeCheckFailure = {
  ok: false;
  statusCode: number | null;
  durationMs: number | null;
  tlsDaysRemaining: number | null;
  finalUrl: string | null;
  errorKind: "timeout" | "tls" | "network" | "redirect" | "ssrf" | "http";
  errorCode: string | null;
};

export type UptimeCheckResult = UptimeCheckSuccess | UptimeCheckFailure;

type ValidatedTarget = Awaited<ReturnType<typeof assertPublicHttpUrl>>;

export type RawUptimeResponse = {
  statusCode: number;
  location: string | null;
  durationMs: number;
  tlsDaysRemaining: number | null;
};

const redirectStatuses = new Set([301, 302, 303, 307, 308]);
function pinnedLookup(target: ValidatedTarget): LookupFunction {
  const address = target.addresses[0];
  if (!address) {
    throw new Error("Validated target has no pinned address");
  }
  const family = address.includes(":") ? 6 : 4;
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  };
}

function reportSafeUrl(input: URL): string {
  const safeUrl = new URL(input.toString());
  safeUrl.username = "";
  safeUrl.password = "";
  safeUrl.search = "";
  safeUrl.hash = "";
  return safeUrl.toString();
}

function tlsDaysRemaining(socket: TLSSocket, now = new Date()): number | null {
  const certificate = socket.getPeerCertificate();
  if (!certificate?.valid_to) return null;
  const expires = Date.parse(certificate.valid_to);
  if (!Number.isFinite(expires)) return null;
  return Math.floor((expires - now.getTime()) / 86_400_000);
}

function requestPinned(
  target: ValidatedTarget,
  method: "HEAD" | "GET",
  timeoutMs: number,
  maxBodyBytes: number,
): Promise<RawUptimeResponse> {
  const transport = target.url.protocol === "https:" ? https : http;
  const startedAt = performance.now();

  return new Promise((resolve, reject) => {
    let timeoutHandle: NodeJS.Timeout | undefined;
    const clear = () => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    };

    const request = transport.request(
      target.url,
      {
        method,
        lookup: pinnedLookup(target),
        headers: {
          accept: "*/*",
          "user-agent": crawlerUserAgent(),
        },
        setHost: true,
      },
      (response) => {
        const tlsDays =
          target.url.protocol === "https:"
            ? tlsDaysRemaining(response.socket as TLSSocket)
            : null;
        let received = 0;
        const finish = () => {
          clear();
          resolve({
            statusCode: response.statusCode ?? 0,
            location:
              typeof response.headers.location === "string"
                ? response.headers.location
                : null,
            durationMs: Math.round(performance.now() - startedAt),
            tlsDaysRemaining: tlsDays,
          });
        };

        if (method === "HEAD") {
          response.resume();
          response.once("end", finish);
          response.once("error", (error) => {
            clear();
            reject(error);
          });
          return;
        }

        response.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (received >= maxBodyBytes) {
            response.destroy();
            finish();
          }
        });
        response.once("end", finish);
        response.once("error", (error) => {
          clear();
          reject(error);
        });
      },
    );

    timeoutHandle = setTimeout(() => {
      const error = new Error(
        "Uptime check timed out",
      ) as NodeJS.ErrnoException;
      error.code = "ETIMEDOUT";
      request.destroy(error);
    }, timeoutMs);

    request.once("error", (error) => {
      clear();
      reject(error);
    });
    request.end();
  });
}

function classifyError(error: unknown): {
  errorKind: UptimeCheckFailure["errorKind"];
  errorCode: string | null;
} {
  if (error instanceof UnsafeTargetError) {
    return { errorKind: "ssrf", errorCode: error.code };
  }
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : null;
  if (code === "ETIMEDOUT") return { errorKind: "timeout", errorCode: code };
  if (
    code &&
    (code.includes("CERT") ||
      code.startsWith("ERR_TLS_") ||
      code.startsWith("UNABLE_TO_"))
  ) {
    return { errorKind: "tls", errorCode: code };
  }
  return { errorKind: "network", errorCode: code };
}

export type UptimeRequester = (
  target: ValidatedTarget,
  method: "HEAD" | "GET",
  timeoutMs: number,
  maxBodyBytes: number,
) => Promise<RawUptimeResponse>;

async function followCheck(
  rawUrl: string,
  method: "HEAD" | "GET",
  resolver: DnsResolver,
  timeoutMs: number,
  maxRedirects: number,
  requester: UptimeRequester,
): Promise<UptimeCheckResult> {
  const redirects: string[] = [];
  let currentUrl = rawUrl;
  let totalDuration = 0;
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return {
        ok: false,
        statusCode: null,
        durationMs: totalDuration || null,
        tlsDaysRemaining: null,
        finalUrl: currentUrl,
        errorKind: "timeout",
        errorCode: "ETIMEDOUT",
      };
    }

    let target: ValidatedTarget;
    try {
      target = await assertPublicHttpUrl(currentUrl, resolver);
    } catch (error) {
      const classified = classifyError(error);
      return {
        ok: false,
        statusCode: null,
        durationMs: totalDuration || null,
        tlsDaysRemaining: null,
        finalUrl: currentUrl,
        ...classified,
      };
    }

    let response: RawUptimeResponse;
    try {
      response = await sharedHostPoliteness.schedule(target.hostname, () =>
        requester(target, method, remaining, UPTIME_MAX_BODY_BYTES),
      );
    } catch (error) {
      const classified = classifyError(error);
      return {
        ok: false,
        statusCode: null,
        durationMs: totalDuration || null,
        tlsDaysRemaining: null,
        finalUrl: reportSafeUrl(target.url),
        ...classified,
      };
    }

    totalDuration += response.durationMs;

    if (redirectStatuses.has(response.statusCode) && response.location) {
      if (redirects.length >= maxRedirects) {
        return {
          ok: false,
          statusCode: response.statusCode,
          durationMs: totalDuration,
          tlsDaysRemaining: response.tlsDaysRemaining,
          finalUrl: reportSafeUrl(target.url),
          errorKind: "redirect",
          errorCode: "TOO_MANY_REDIRECTS",
        };
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(response.location, target.url);
      } catch {
        return {
          ok: false,
          statusCode: response.statusCode,
          durationMs: totalDuration,
          tlsDaysRemaining: response.tlsDaysRemaining,
          finalUrl: reportSafeUrl(target.url),
          errorKind: "redirect",
          errorCode: "INVALID_REDIRECT",
        };
      }
      redirects.push(nextUrl.toString());
      currentUrl = nextUrl.toString();
      continue;
    }

    const finalUrl = reportSafeUrl(target.url);
    if (response.statusCode >= 200 && response.statusCode < 400) {
      return {
        ok: true,
        statusCode: response.statusCode,
        durationMs: totalDuration,
        tlsDaysRemaining: response.tlsDaysRemaining,
        finalUrl,
      };
    }

    return {
      ok: false,
      statusCode: response.statusCode,
      durationMs: totalDuration,
      tlsDaysRemaining: response.tlsDaysRemaining,
      finalUrl,
      errorKind: "http",
      errorCode: `HTTP_${response.statusCode}`,
    };
  }
}

export async function runUptimeHttpCheck(
  rawUrl: string,
  options: {
    resolver?: DnsResolver;
    timeoutMs?: number;
    maxRedirects?: number;
    requester?: UptimeRequester;
  } = {},
): Promise<UptimeCheckResult> {
  const resolver = options.resolver ?? defaultDnsResolver;
  const timeoutMs = options.timeoutMs ?? UPTIME_CHECK_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? 5;
  const requester = options.requester ?? requestPinned;

  const head = await followCheck(
    rawUrl,
    "HEAD",
    resolver,
    timeoutMs,
    maxRedirects,
    requester,
  );
  if (head.ok || head.errorKind === "ssrf") return head;
  return followCheck(
    rawUrl,
    "GET",
    resolver,
    timeoutMs,
    maxRedirects,
    requester,
  );
}

export function extraUrlAllowed(
  siteCanonicalUrl: string,
  extraUrl: string,
): boolean {
  try {
    const site = new URL(siteCanonicalUrl);
    const extra = new URL(extraUrl);
    if (extra.protocol !== "http:" && extra.protocol !== "https:") return false;
    const siteHost = site.hostname.toLowerCase().replace(/\.$/, "");
    const extraHost = extra.hostname.toLowerCase().replace(/\.$/, "");
    return extraHost === siteHost || extraHost.endsWith(`.${siteHost}`);
  } catch {
    return false;
  }
}
