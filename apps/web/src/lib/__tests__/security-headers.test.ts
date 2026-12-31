import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  buildHstsHeaderValue,
  DEFAULT_HSTS_MAX_AGE_SECONDS,
  hstsHeaderValue,
  hstsMaxAgeSeconds,
  shouldSendHsts,
} from "../security-headers";

describe("security headers", () => {
  it("builds a nonce CSP without unsafe-eval in production", () => {
    const csp = buildContentSecurityPolicy("abc123", "production");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain(
      "form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
    );
    expect(csp).not.toContain("unsafe-eval");
  });

  it("allows unsafe-eval only in development", () => {
    expect(buildContentSecurityPolicy("abc123", "development")).toContain(
      "'unsafe-eval'",
    );
  });

  it("rejects a malformed nonce", () => {
    expect(() => buildContentSecurityPolicy("abc 123", "production")).toThrow(
      /nonce/i,
    );
  });

  it("enables HSTS only for a production HTTPS origin", () => {
    expect(shouldSendHsts("production", "https://webprobe.fr")).toBe(true);
    expect(shouldSendHsts("production", "http://localhost:3000")).toBe(false);
    expect(shouldSendHsts("development", "https://webprobe.fr")).toBe(false);
  });

  it("uses a short first-rollout HSTS value without includeSubDomains", () => {
    expect(DEFAULT_HSTS_MAX_AGE_SECONDS).toBe(300);
    expect(hstsMaxAgeSeconds(undefined)).toBe(300);
    expect(buildHstsHeaderValue(300)).toBe("max-age=300");
    expect(hstsHeaderValue).toBe("max-age=300");
    expect(hstsHeaderValue).not.toContain("includeSubDomains");
    expect(hstsHeaderValue).not.toContain("preload");
  });
});
