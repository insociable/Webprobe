import { isIP } from "node:net";

type EnvLike = Record<string, string | undefined>;

export function trustCloudflareConnectingIp(
  env: EnvLike = process.env,
): boolean {
  return env.WEBPROBE_TRUST_CF_CONNECTING_IP === "1";
}

export function trustedProxyAddresses(env: EnvLike = process.env): string[] {
  const raw = env.WEBPROBE_TRUSTED_PROXY_IPS?.trim();
  if (!raw) return ["127.0.0.1", "::1"];
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function parseSingleIp(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes(",") || /\s/.test(trimmed)) return null;
  if (isIP(trimmed)) return trimmed;
  if (trimmed.toLowerCase().startsWith("::ffff:")) {
    const mapped = trimmed.slice(7);
    if (isIP(mapped) === 4) return mapped;
  }
  return null;
}

function firstForwardedHop(value: string | null): string | null {
  if (!value) return null;
  return parseSingleIp(value.split(",")[0] ?? "");
}

/**
 * Resolve the client IP for auth rate limiting.
 *
 * Production sits behind cloudflared then nginx on loopback, with Next.js
 * bound to 127.0.0.1:3100. CF-Connecting-IP is trusted only when
 * WEBPROBE_TRUST_CF_CONNECTING_IP=1, which operators must enable solely
 * because nginx overwrites that header from the local tunnel hop.
 * A multi-value or malformed header is ignored.
 */
export function resolveTrustedClientIp(
  headers: Headers,
  env: EnvLike = process.env,
): string | null {
  if (trustCloudflareConnectingIp(env)) {
    return parseSingleIp(headers.get("cf-connecting-ip"));
  }

  return (
    parseSingleIp(headers.get("x-real-ip")) ??
    firstForwardedHop(headers.get("x-forwarded-for"))
  );
}

export function withTrustedClientIp(
  request: Request,
  env: EnvLike = process.env,
): Request {
  const headers = new Headers(request.headers);
  const trusted = resolveTrustedClientIp(headers, env);

  headers.delete("cf-connecting-ip");
  if (trustCloudflareConnectingIp(env)) {
    if (trusted) headers.set("cf-connecting-ip", trusted);
  } else if (trusted) {
    headers.set("x-real-ip", trusted);
  }

  return new Request(request, { headers });
}
