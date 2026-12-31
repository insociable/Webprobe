import { createHmac, timingSafeEqual } from "node:crypto";
import {
  assertPublicHttpUrl,
  defaultDnsResolver,
  isOfficialDiscordWebhookUrl,
  isOfficialSlackWebhookUrl,
  type DnsResolver,
} from "@agency-saas/security";
import { crawlerUserAgent } from "./crawler/identity.js";
import { sharedHostPoliteness } from "./crawler/politeness.js";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";

export const WEBHOOK_SIGNATURE_HEADER = "x-webprobe-signature";
export const WEBHOOK_TIMESTAMP_HEADER = "x-webprobe-timestamp";

export function signWebhookBody(
  secret: string,
  timestamp: string,
  body: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`, "utf8")
    .digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  body: string,
  signature: string,
): boolean {
  const expected = signWebhookBody(secret, timestamp, body);
  const actual = signature.replace(/^sha256=/, "");
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(actual, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function webhookRetryDelayMs(attemptCount: number): number {
  const exponent = Math.max(0, Math.min(attemptCount - 1, 6));
  return Math.min(60 * 60_000, 30_000 * 2 ** exponent);
}

export async function assertSafeWebhookDestination(
  rawUrl: string,
  kind: "webhook" | "slack" | "discord",
  resolver: DnsResolver = defaultDnsResolver,
): Promise<Awaited<ReturnType<typeof assertPublicHttpUrl>>> {
  if (kind === "slack" && !isOfficialSlackWebhookUrl(rawUrl)) {
    throw new Error("slack-host-invalid");
  }
  if (kind === "discord" && !isOfficialDiscordWebhookUrl(rawUrl)) {
    throw new Error("discord-host-invalid");
  }
  if (kind === "webhook") {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") {
      throw new Error("webhook-https-required");
    }
  }
  return assertPublicHttpUrl(rawUrl, resolver);
}

function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const address = addresses[0];
  if (!address) throw new Error("Validated webhook has no pinned address");
  const family = address.includes(":") ? 6 : 4;
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  };
}

export async function postWebhookJson(options: {
  url: string;
  kind: "webhook" | "slack" | "discord";
  body: string;
  headers?: Record<string, string>;
  resolver?: DnsResolver;
  timeoutMs?: number;
}): Promise<{ statusCode: number }> {
  const resolver = options.resolver ?? defaultDnsResolver;
  const timeoutMs = options.timeoutMs ?? 8_000;
  let currentUrl = options.url;
  const deadline = Date.now() + timeoutMs;

  for (let hop = 0; hop < 4; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      const error = new Error("Webhook timed out") as NodeJS.ErrnoException;
      error.code = "ETIMEDOUT";
      throw error;
    }
    const target = await assertSafeWebhookDestination(
      currentUrl,
      hop === 0 ? options.kind : "webhook",
      resolver,
    );
    const result = await sharedHostPoliteness.schedule(target.hostname, () =>
      postOnce(
        target.url,
        target.addresses,
        options.body,
        options.headers,
        remaining,
      ),
    );
    if (
      result.statusCode >= 300 &&
      result.statusCode < 400 &&
      result.location
    ) {
      currentUrl = new URL(result.location, target.url).toString();
      continue;
    }
    if (result.statusCode < 200 || result.statusCode >= 300) {
      const error = new Error(
        "Webhook delivery failed",
      ) as NodeJS.ErrnoException;
      error.code = `HTTP_${result.statusCode}`;
      throw error;
    }
    return { statusCode: result.statusCode };
  }

  const error = new Error(
    "Too many webhook redirects",
  ) as NodeJS.ErrnoException;
  error.code = "TOO_MANY_REDIRECTS";
  throw error;
}

function postOnce(
  url: URL,
  addresses: readonly string[],
  body: string,
  headers: Record<string, string> | undefined,
  timeoutMs: number,
): Promise<{ statusCode: number; location: string | null }> {
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method: "POST",
        lookup: pinnedLookup(addresses),
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "user-agent": crawlerUserAgent(),
          ...headers,
        },
        setHost: true,
      },
      (response) => {
        response.resume();
        response.once("end", () => {
          resolve({
            statusCode: response.statusCode ?? 0,
            location:
              typeof response.headers.location === "string"
                ? response.headers.location
                : null,
          });
        });
      },
    );
    const timeoutHandle = setTimeout(() => {
      const error = new Error("Webhook timed out") as NodeJS.ErrnoException;
      error.code = "ETIMEDOUT";
      request.destroy(error);
    }, timeoutMs);
    request.once("error", (error) => {
      clearTimeout(timeoutHandle);
      reject(error);
    });
    request.once("close", () => clearTimeout(timeoutHandle));
    request.end(body);
  });
}

export function slackPayload(text: string): string {
  return JSON.stringify({ text });
}

export function discordPayload(text: string): string {
  return JSON.stringify({ content: text.slice(0, 1900) });
}
