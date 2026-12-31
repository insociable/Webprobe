const noncePattern = /^[A-Za-z0-9+/=]+$/;

export function createCspNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

export function buildContentSecurityPolicy(
  nonce: string,
  environment: string | undefined = process.env.NODE_ENV,
): string {
  if (!noncePattern.test(nonce)) {
    throw new Error("Invalid CSP nonce");
  }

  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    environment === "development" ? "'unsafe-eval'" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // Tailwind and React still emit inline style attributes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function shouldSendHsts(
  environment: string | undefined = process.env.NODE_ENV,
  publicOrigin: string | undefined = process.env.BETTER_AUTH_URL,
): boolean {
  if (environment !== "production") return false;
  try {
    return new URL(publicOrigin ?? "").protocol === "https:";
  } catch {
    return false;
  }
}

// First production rollout: short max-age, no includeSubDomains, no preload.
// Raise WEBPROBE_HSTS_MAX_AGE only after every subdomain is confirmed on HTTPS.
// next.config.ts freezes this value at build time; keep the same env at runtime.
export const DEFAULT_HSTS_MAX_AGE_SECONDS = 300;

export function hstsMaxAgeSeconds(
  raw: string | undefined = process.env.WEBPROBE_HSTS_MAX_AGE,
): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_HSTS_MAX_AGE_SECONDS;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return DEFAULT_HSTS_MAX_AGE_SECONDS;
  }
  return parsed;
}

export function buildHstsHeaderValue(
  maxAgeSeconds: number = hstsMaxAgeSeconds(),
): string {
  return `max-age=${maxAgeSeconds}`;
}

export const hstsHeaderValue = buildHstsHeaderValue();
