import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_RATE_LIMIT_MEMORY_MAX,
  authRateLimitKey,
  authRateLimitMemorySizeForTests,
  consumeAuthRateLimit,
  isAuthRateLimitedPath,
  resetAuthRateLimitMemoryForTests,
} from "../auth-rate-limit";

vi.mock("../valkey", () => ({
  incrementWindowCounter: vi.fn(),
}));

import { incrementWindowCounter } from "../valkey";

const increment = vi.mocked(incrementWindowCounter);

describe("auth rate limit", () => {
  afterEach(() => {
    increment.mockReset();
    resetAuthRateLimitMemoryForTests();
    vi.restoreAllMocks();
  });

  it("covers sign-in, sign-up, reset and verification paths", () => {
    expect(isAuthRateLimitedPath("/sign-in/email-otp")).toBe(true);
    expect(isAuthRateLimitedPath("/sign-up/email")).toBe(true);
    expect(isAuthRateLimitedPath("/request-password-reset")).toBe(true);
    expect(isAuthRateLimitedPath("/email-otp/send-verification-otp")).toBe(
      true,
    );
    expect(isAuthRateLimitedPath("/get-session")).toBe(false);
  });

  it("keys attempts by path, IP and email", () => {
    expect(
      authRateLimitKey("/sign-in/email-otp", "203.0.113.10", "a@example.com"),
    ).toBe("auth-rl:/sign-in/email-otp:203.0.113.10:a@example.com");
  });

  it("rejects the sixth attempt in the Valkey window", async () => {
    increment.mockResolvedValueOnce(5).mockResolvedValueOnce(6);
    await expect(consumeAuthRateLimit("k")).resolves.toMatchObject({
      allowed: true,
    });
    await expect(consumeAuthRateLimit("k")).resolves.toMatchObject({
      allowed: false,
    });
  });

  it("fails open to an in-process counter when Valkey is down", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    increment.mockResolvedValue(null);

    for (let i = 0; i < 5; i += 1) {
      await expect(consumeAuthRateLimit("down")).resolves.toMatchObject({
        allowed: true,
      });
    }
    await expect(consumeAuthRateLimit("down")).resolves.toMatchObject({
      allowed: false,
    });
    expect(error).toHaveBeenCalled();
  });

  it("purges expired in-process counters and caps store size", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    increment.mockResolvedValue(null);

    await consumeAuthRateLimit("expired", 0);
    expect(authRateLimitMemorySizeForTests()).toBe(1);
    await consumeAuthRateLimit("fresh");
    expect(authRateLimitMemorySizeForTests()).toBe(1);

    for (let i = 0; i < AUTH_RATE_LIMIT_MEMORY_MAX + 25; i += 1) {
      await consumeAuthRateLimit(`cap-${i}`);
    }
    expect(authRateLimitMemorySizeForTests()).toBe(AUTH_RATE_LIMIT_MEMORY_MAX);
    expect(error).toHaveBeenCalled();
  });
});
