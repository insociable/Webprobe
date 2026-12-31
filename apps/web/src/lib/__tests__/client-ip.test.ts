import { describe, expect, it } from "vitest";
import {
  parseSingleIp,
  resolveTrustedClientIp,
  withTrustedClientIp,
} from "../client-ip";

describe("trusted client IP", () => {
  it("accepts a single IPv4 or IPv6 address", () => {
    expect(parseSingleIp("203.0.113.10")).toBe("203.0.113.10");
    expect(parseSingleIp("2001:db8::1")).toBe("2001:db8::1");
    expect(parseSingleIp("203.0.113.10, 198.51.100.2")).toBeNull();
    expect(parseSingleIp("not-an-ip")).toBeNull();
  });

  it("trusts CF-Connecting-IP only when the production flag is set", () => {
    const headers = new Headers({
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "198.51.100.9",
    });

    expect(
      resolveTrustedClientIp(headers, {
        WEBPROBE_TRUST_CF_CONNECTING_IP: "1",
      }),
    ).toBe("203.0.113.10");
    expect(resolveTrustedClientIp(headers, {})).toBe("198.51.100.9");
  });

  it("strips a spoofed Cloudflare header when the flag is off", () => {
    const request = new Request("http://localhost/api/auth/sign-in/email-otp", {
      headers: {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.9",
      },
    });
    const sanitized = withTrustedClientIp(request, {});
    expect(sanitized.headers.get("cf-connecting-ip")).toBeNull();
    expect(sanitized.headers.get("x-real-ip")).toBe("198.51.100.9");
  });
});
