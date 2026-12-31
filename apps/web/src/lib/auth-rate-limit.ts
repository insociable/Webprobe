import { incrementWindowCounter } from "./valkey";

export const AUTH_RATE_LIMIT_MESSAGE =
  "Trop de tentatives. Réessayez dans quelques minutes.";

const WINDOW_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 5;

const EMAIL_PATHS = new Set([
  "/sign-in/email",
  "/sign-in/email-otp",
  "/sign-up/email",
  "/request-password-reset",
  "/forget-password",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/send-verification-email",
  "/email-otp/send-verification-otp",
  "/email-otp/verify-email",
  "/magic-link/send",
  "/sign-in/magic-link",
]);

type MemoryEntry = { count: number; resetAt: number };

const memoryStore = new Map<string, MemoryEntry>();
export const AUTH_RATE_LIMIT_MEMORY_MAX = 10_000;

function purgeExpiredMemoryEntries(now: number) {
  for (const [key, entry] of memoryStore) {
    if (entry.resetAt <= now) {
      memoryStore.delete(key);
    }
  }
}

function evictOldestMemoryEntry() {
  const oldest = memoryStore.keys().next().value;
  if (oldest !== undefined) {
    memoryStore.delete(oldest);
  }
}

export function isAuthRateLimitedPath(path: string): boolean {
  return EMAIL_PATHS.has(path);
}

export function authRateLimitKey(
  path: string,
  ip: string,
  email: string | null,
): string {
  const identity = email ? `${ip}:${email}` : ip;
  return `auth-rl:${path}:${identity}`;
}

function consumeMemory(key: string, windowSeconds: number, max: number) {
  const now = Date.now();
  purgeExpiredMemoryEntries(now);
  const current = memoryStore.get(key);
  if (!current || current.resetAt <= now) {
    if (
      !memoryStore.has(key) &&
      memoryStore.size >= AUTH_RATE_LIMIT_MEMORY_MAX
    ) {
      evictOldestMemoryEntry();
    }
    memoryStore.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, retryAfter: null as number | null };
  }
  current.count += 1;
  if (current.count > max) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfter: null as number | null };
}

export async function consumeAuthRateLimit(
  key: string,
  windowSeconds = WINDOW_SECONDS,
  max = MAX_ATTEMPTS,
): Promise<{ allowed: boolean; retryAfter: number | null }> {
  const count = await incrementWindowCounter(key, windowSeconds);
  if (count === null) {
    console.error(
      "Auth rate limiter Valkey unavailable; falling back to in-process counters",
    );
    return consumeMemory(key, windowSeconds, max);
  }
  if (count > max) {
    return { allowed: false, retryAfter: windowSeconds };
  }
  return { allowed: true, retryAfter: null };
}

export function resetAuthRateLimitMemoryForTests() {
  memoryStore.clear();
}

export function authRateLimitMemorySizeForTests() {
  return memoryStore.size;
}

export const authRateLimitStorage = {
  async consume(key: string, rule: { window: number; max: number }) {
    return consumeAuthRateLimit(key, rule.window, rule.max);
  },
};

export function normalizeAuthEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.includes("@") ? email : null;
}
