import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { lookup as dnsLookup, Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export class UnsafeTargetError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "UnsafeTargetError";
  }
}

export type DnsAnswer = {
  address: string;
  family: 4 | 6;
};

export type DnsResolver = (hostname: string) => Promise<readonly DnsAnswer[]>;

export const defaultDnsResolver: DnsResolver = async (hostname) => {
  const answers = await dnsLookup(hostname, { all: true, verbatim: true });
  return answers.map(({ address, family }) => ({
    address,
    family: family as 4 | 6,
  }));
};

const blockedHostSuffixes = [".localhost", ".local", ".internal", ".lan"];

export function isIpLiteral(address: string): boolean {
  return ipaddr.isValid(address);
}

function ipv4FromCompatibleIpv6(parsed: ipaddr.IPv6): string | null {
  const parts = parsed.parts;
  if (
    parts[0] === 0 &&
    parts[1] === 0 &&
    parts[2] === 0 &&
    parts[3] === 0 &&
    parts[4] === 0 &&
    parts[5] === 0 &&
    !(parts[6] === 0 && (parts[7] === 0 || parts[7] === 1))
  ) {
    const high = parts[6] ?? 0;
    const low = parts[7] ?? 0;
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return null;
}

export function isPublicIp(address: string): boolean {
  try {
    const parsed = ipaddr.parse(address);
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddr.IPv6;
      const compatible = ipv4FromCompatibleIpv6(ipv6);
      if (compatible) {
        return ipaddr.parse(compatible).range() === "unicast";
      }
      if (ipv6.isIPv4MappedAddress()) {
        return ipv6.toIPv4Address().range() === "unicast";
      }
    }
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

function normalizedHostname(url: URL): string {
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

function validateUrlShape(url: URL, hostname: string): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeTargetError(
      "scheme",
      "Only HTTP and HTTPS targets are allowed",
    );
  }
  if (url.username || url.password) {
    throw new UnsafeTargetError(
      "credentials",
      "Credentials in target URLs are forbidden",
    );
  }
  const expectedPort = url.protocol === "https:" ? "443" : "80";
  if (url.port && url.port !== expectedPort) {
    throw new UnsafeTargetError(
      "port",
      "Only standard HTTP(S) ports are allowed",
    );
  }
  if (
    hostname === "localhost" ||
    blockedHostSuffixes.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new UnsafeTargetError("hostname", "Local hostnames are forbidden");
  }
}

export async function assertPublicHttpUrl(
  rawUrl: string,
  resolver: DnsResolver = defaultDnsResolver,
): Promise<{ url: URL; hostname: string; addresses: readonly string[] }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeTargetError("url", "Target is not a valid absolute URL");
  }

  const hostname = normalizedHostname(url);
  validateUrlShape(url, hostname);

  const literalFamily = ipaddr.isValid(hostname);
  const answers = literalFamily
    ? [
        {
          address: hostname,
          family: ipaddr.parse(hostname).kind() === "ipv4" ? 4 : 6,
        } as DnsAnswer,
      ]
    : await resolver(hostname).catch(() => {
        throw new UnsafeTargetError(
          "dns",
          "Target hostname could not be resolved",
        );
      });

  if (answers.length === 0) {
    throw new UnsafeTargetError(
      "dns-empty",
      "Target hostname has no IP address",
    );
  }

  const addresses = [...new Set(answers.map(({ address }) => address))];
  if (addresses.some((address) => !isPublicIp(address))) {
    throw new UnsafeTargetError(
      "non-public-ip",
      "Target resolves to a non-public IP address",
    );
  }

  return { url, hostname, addresses };
}

const reportShareTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function getReportTokenSecret(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const dedicated = env.REPORT_TOKEN_SECRET?.trim();
  const fallback = env.BETTER_AUTH_SECRET?.trim();
  if (env.NODE_ENV === "production" && (!dedicated || dedicated === fallback)) {
    throw new Error("Production requires a distinct REPORT_TOKEN_SECRET");
  }
  const secret = dedicated || fallback;
  if (!secret || secret.length < 32) {
    throw new Error("Report token secret must contain at least 32 characters");
  }
  return secret;
}

export function getReportPublicBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = env.REPORT_PUBLIC_BASE_URL?.trim();
  if (env.NODE_ENV === "production" && !configured) {
    throw new Error("Production requires REPORT_PUBLIC_BASE_URL");
  }
  const value =
    configured || env.BETTER_AUTH_URL?.trim() || "http://localhost:3000";
  const url = new URL(value);
  if (
    env.NODE_ENV === "production"
      ? url.protocol !== "https:"
      : url.protocol !== "http:" && url.protocol !== "https:"
  ) {
    throw new Error("Report public base URL must use HTTPS in production");
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Report public base URL must be an origin without credentials",
    );
  }
  return url.origin;
}

function reportTokenKey(secret: string): Buffer {
  if (secret.length < 32) {
    throw new Error("Report token secret must contain at least 32 characters");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function generateReportShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isReportShareToken(value: string): boolean {
  return reportShareTokenPattern.test(value);
}

export function hashReportShareToken(token: string): string {
  if (!isReportShareToken(token)) {
    throw new Error("Invalid report share token");
  }
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function encryptReportShareToken(token: string, secret: string): string {
  if (!isReportShareToken(token)) {
    throw new Error("Invalid report share token");
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", reportTokenKey(secret), iv);
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    "v1",
    iv.toString("base64url"),
    ciphertext.toString("base64url"),
    tag.toString("base64url"),
  ].join(".");
}

const secretCiphertextPattern =
  /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function getSecretEncryptionKey(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const dedicated = env.WEBPROBE_SECRET_ENCRYPTION_KEY?.trim();
  const fallback = env.BETTER_AUTH_SECRET?.trim();
  if (env.NODE_ENV === "production" && (!dedicated || dedicated === fallback)) {
    throw new Error(
      "Production requires a distinct WEBPROBE_SECRET_ENCRYPTION_KEY",
    );
  }
  const secret = dedicated || fallback;
  if (!secret || secret.length < 32) {
    throw new Error(
      "Secret encryption key must contain at least 32 characters",
    );
  }
  return secret;
}

function secretEncryptionKeyBytes(secret: string): Buffer {
  if (secret.length < 32) {
    throw new Error(
      "Secret encryption key must contain at least 32 characters",
    );
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(plaintext: string, secret: string): string {
  if (!plaintext || plaintext.length > 4096) {
    throw new Error("Invalid secret payload");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    secretEncryptionKeyBytes(secret),
    iv,
  );
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    ciphertext.toString("base64url"),
    tag.toString("base64url"),
  ].join(".");
}

export function decryptSecret(encrypted: string, secret: string): string {
  if (!secretCiphertextPattern.test(encrypted)) {
    throw new Error("Invalid encrypted secret");
  }
  const parts = encrypted.split(".");
  const [, ivValue, ciphertextValue, tagValue] = parts;
  if (!ivValue || !ciphertextValue || !tagValue) {
    throw new Error("Invalid encrypted secret");
  }
  try {
    const iv = Buffer.from(ivValue, "base64url");
    const ciphertext = Buffer.from(ciphertextValue, "base64url");
    const tag = Buffer.from(tagValue, "base64url");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
      throw new Error("Invalid encrypted secret");
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      secretEncryptionKeyBytes(secret),
      iv,
    );
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Invalid encrypted secret");
  }
}

export function maskSecretHint(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    const tail = trimmed.slice(-4);
    return `${url.hostname} …${tail}`;
  } catch {
    if (trimmed.length <= 4) return "••••";
    return `…${trimmed.slice(-4)}`;
  }
}

const slackWebhookHosts = new Set(["hooks.slack.com"]);
const discordWebhookHosts = new Set(["discord.com", "discordapp.com"]);

export function isOfficialSlackWebhookUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      slackWebhookHosts.has(url.hostname.toLowerCase()) &&
      url.pathname.startsWith("/services/") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function isOfficialDiscordWebhookUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      discordWebhookHosts.has(url.hostname.toLowerCase()) &&
      url.pathname.startsWith("/api/webhooks/") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function decryptReportShareToken(
  encrypted: string,
  secret: string,
): string {
  const parts = encrypted.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted report token");
  }

  const [, ivValue, ciphertextValue, tagValue] = parts;
  if (!ivValue || !ciphertextValue || !tagValue) {
    throw new Error("Invalid encrypted report token");
  }

  try {
    const iv = Buffer.from(ivValue, "base64url");
    const ciphertext = Buffer.from(ciphertextValue, "base64url");
    const tag = Buffer.from(tagValue, "base64url");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
      throw new Error("Invalid encrypted report token");
    }

    const decipher = createDecipheriv(
      "aes-256-gcm",
      reportTokenKey(secret),
      iv,
    );
    decipher.setAuthTag(tag);
    const token = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");

    if (!isReportShareToken(token)) {
      throw new Error("Invalid decrypted report token");
    }
    return token;
  } catch {
    throw new Error("Invalid encrypted report token");
  }
}

export const DEFAULT_SITE_OWNERSHIP_PROOF_TTL_DAYS = 30;
export const MIN_SITE_OWNERSHIP_PROOF_TTL_DAYS = 1;
export const MAX_SITE_OWNERSHIP_PROOF_TTL_DAYS = 90;

export type OwnershipDnsFailure = "missing" | "unavailable";

export function canonicalSiteOrigin(canonicalUrl: string): string {
  const url = new URL(canonicalUrl);
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid canonical URL for ownership proof");
  }
  const hostname = normalizedHostname(url);
  if (ipaddr.isValid(hostname)) {
    throw new Error("DNS ownership proof requires a domain hostname");
  }
  return url.origin;
}

export function siteOwnershipRecordName(canonicalUrl: string): string {
  const url = new URL(canonicalUrl);
  canonicalSiteOrigin(canonicalUrl);
  const hostname = normalizedHostname(url);
  return `_agency-monitor.${hostname}`;
}

export function matchesSiteOwnershipToken(
  answers: readonly (readonly string[])[],
  expectedHash: string,
): boolean {
  if (!/^[a-f0-9]{64}$/.test(expectedHash) || answers.length > 32) {
    return false;
  }
  const expected = Buffer.from(expectedHash, "hex");
  for (const fragments of answers) {
    const record = fragments.join("");
    if (record.length > 1024) continue;
    const actual = createHash("sha256").update(record, "utf8").digest();
    if (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected)
    ) {
      return true;
    }
  }
  return false;
}

export function classifyOwnershipDnsFailure(
  error: unknown,
): OwnershipDnsFailure {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "";
  return code === "ENODATA" || code === "ENOTFOUND" ? "missing" : "unavailable";
}

export function getSiteOwnershipProofTtlMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.SITE_OWNERSHIP_PROOF_TTL_DAYS?.trim();
  if (!raw) return DEFAULT_SITE_OWNERSHIP_PROOF_TTL_DAYS * 24 * 60 * 60 * 1000;
  if (!/^\d+$/.test(raw)) {
    throw new Error("SITE_OWNERSHIP_PROOF_TTL_DAYS must be an integer");
  }
  const days = Number(raw);
  if (
    !Number.isSafeInteger(days) ||
    days < MIN_SITE_OWNERSHIP_PROOF_TTL_DAYS ||
    days > MAX_SITE_OWNERSHIP_PROOF_TTL_DAYS
  ) {
    throw new Error(
      `SITE_OWNERSHIP_PROOF_TTL_DAYS must be between ${MIN_SITE_OWNERSHIP_PROOF_TTL_DAYS} and ${MAX_SITE_OWNERSHIP_PROOF_TTL_DAYS}`,
    );
  }
  return days * 24 * 60 * 60 * 1000;
}

export type SiteOwnershipProof = {
  canonicalUrl: string;
  status: string;
  verifiedAt: Date | null;
  ownershipTokenHash: string | null;
  ownershipRecordName: string | null;
  ownershipOrigin: string | null;
  ownershipGeneration: string | null;
  ownershipVerifiedAt: Date | null;
  ownershipExpiresAt: Date | null;
  ownershipRevalidatedAt: Date | null;
  ownershipInvalidatedAt: Date | null;
};

/** Historical rows without a durable proof never authorize verified scans. */
export function hasCurrentSiteOwnershipProof(
  site: SiteOwnershipProof,
  now = new Date(),
): boolean {
  if (
    site.status !== "active" ||
    !site.verifiedAt ||
    !site.ownershipTokenHash ||
    !/^[a-f0-9]{64}$/.test(site.ownershipTokenHash) ||
    !site.ownershipRecordName ||
    !site.ownershipOrigin ||
    !site.ownershipGeneration ||
    !site.ownershipVerifiedAt ||
    !site.ownershipExpiresAt ||
    !site.ownershipRevalidatedAt ||
    site.ownershipInvalidatedAt
  )
    return false;
  try {
    return (
      site.ownershipOrigin === canonicalSiteOrigin(site.canonicalUrl) &&
      site.ownershipRecordName === siteOwnershipRecordName(site.canonicalUrl) &&
      site.ownershipVerifiedAt.getTime() <= now.getTime() &&
      site.ownershipRevalidatedAt.getTime() >=
        site.ownershipVerifiedAt.getTime() &&
      site.ownershipRevalidatedAt.getTime() <= now.getTime() &&
      site.ownershipExpiresAt.getTime() > now.getTime()
    );
  } catch {
    return false;
  }
}

export const DEFAULT_DNS_VERIFY_RESOLVERS = [
  "1.1.1.1",
  "1.0.0.1",
  "8.8.8.8",
  "9.9.9.9",
] as const;

export function parseDnsVerifyResolvers(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const raw = env.WEBPROBE_DNS_VERIFY_RESOLVERS?.trim();
  if (!raw) return [...DEFAULT_DNS_VERIFY_RESOLVERS];
  const servers = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (servers.length === 0) return [...DEFAULT_DNS_VERIFY_RESOLVERS];
  for (const server of servers) {
    if (isIP(server) === 0) {
      throw new Error(
        "WEBPROBE_DNS_VERIFY_RESOLVERS must be a comma-separated list of IP addresses",
      );
    }
  }
  return servers;
}

export type TxtLookup = (hostname: string) => Promise<string[][]>;

async function withDnsTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  cancel?: () => void,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          cancel?.();
          reject(
            Object.assign(new Error("DNS TXT lookup timed out"), {
              code: "ETIMEOUT",
            }),
          );
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolveTxtWithPublicResolvers(
  name: string,
  options: {
    servers?: readonly string[];
    timeoutMs?: number;
    queryServer?: (server: string, hostname: string) => Promise<string[][]>;
    systemLookup?: TxtLookup;
  } = {},
): Promise<string[][]> {
  const servers = options.servers ?? parseDnsVerifyResolvers();
  const publicTimeoutMs = options.timeoutMs ?? 3_000;
  const fallbackTimeoutMs = 2_000;
  const queryServer =
    options.queryServer ??
    (async (server, hostname) => {
      const resolver = new Resolver();
      resolver.setServers([server]);
      return withDnsTimeout(
        resolver.resolveTxt(hostname),
        publicTimeoutMs,
        () => resolver.cancel(),
      );
    });
  const systemLookup =
    options.systemLookup ??
    (async (hostname) => {
      const resolver = new Resolver();
      return withDnsTimeout(
        resolver.resolveTxt(hostname),
        fallbackTimeoutMs,
        () => resolver.cancel(),
      );
    });

  const successes: string[][] = [];
  let errorCount = 0;
  let missingCount = 0;

  await Promise.all(
    servers.map(async (server) => {
      try {
        const records = await queryServer(server, name);
        successes.push(...records);
      } catch (error) {
        if (classifyOwnershipDnsFailure(error) === "missing") {
          missingCount += 1;
        } else {
          errorCount += 1;
        }
      }
    }),
  );

  if (successes.length > 0) return successes;
  if (errorCount === servers.length) {
    return systemLookup(name);
  }
  const missing = Object.assign(new Error("DNS TXT record not found"), {
    code: missingCount > 0 ? "ENOTFOUND" : "ETIMEOUT",
  });
  throw missing;
}
