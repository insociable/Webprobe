import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  parseSingleIp,
  resolveTrustedClientIp,
  withTrustedClientIp,
} from "../client-ip";

function asRouteHandlerRequest(request: NextRequest): Request {
  // Next.js 16 wraps the handler request in a Proxy. On Node.js 24 that
  // Proxy cannot satisfy undici's private-field brand check.
  return new Proxy(request, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as Request;
}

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

  it("reconstructs a NextRequest GET without cloning the proxied object", () => {
    const controller = new AbortController();
    const request = asRouteHandlerRequest(
      new NextRequest("http://localhost/api/auth/get-session", {
        headers: {
          "cf-connecting-ip": "203.0.113.10",
          "x-forwarded-for": "198.51.100.9",
        },
        signal: controller.signal,
      }),
    );

    const sanitized = withTrustedClientIp(request, {});
    expect(sanitized.method).toBe("GET");
    expect(sanitized.url).toBe("http://localhost/api/auth/get-session");
    expect(sanitized.body).toBeNull();
    expect(sanitized.headers.get("cf-connecting-ip")).toBeNull();
    expect(sanitized.headers.get("x-real-ip")).toBe("198.51.100.9");
    controller.abort();
    expect(sanitized.signal.aborted).toBe(true);
  });

  it("reconstructs a NextRequest POST and preserves the JSON body", async () => {
    const payload = { email: "a@example.com", otp: "123456" };
    const controller = new AbortController();
    const request = asRouteHandlerRequest(
      new NextRequest("http://localhost/api/auth/sign-in/email-otp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.44",
          "x-real-ip": "198.51.100.8",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }),
    );

    const sanitized = withTrustedClientIp(request, {
      WEBPROBE_TRUST_CF_CONNECTING_IP: "1",
    });
    expect(sanitized.method).toBe("POST");
    expect(sanitized.headers.get("cf-connecting-ip")).toBe("203.0.113.44");
    expect(sanitized.headers.get("content-type")).toBe("application/json");
    await expect(sanitized.json()).resolves.toEqual(payload);
    controller.abort();
    expect(sanitized.signal.aborted).toBe(true);
  });
});
