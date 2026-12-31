import {
  DEFAULT_HOST_CONCURRENCY,
  MAX_RETRY_AFTER_MS,
  resolveCrawlDelayMs,
} from "./config.js";

type HostState = {
  active: number;
  lastStartedAt: number;
  queue: Array<() => void>;
};

export type HostPolitenessOptions = {
  delayMs?: number;
  concurrency?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class HostPolitenessGate {
  private readonly hosts = new Map<string, HostState>();
  private delayMs: number;
  private readonly concurrency: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: HostPolitenessOptions = {}) {
    this.delayMs = options.delayMs ?? resolveCrawlDelayMs();
    this.concurrency = Math.max(
      1,
      options.concurrency ?? DEFAULT_HOST_CONCURRENCY,
    );
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? defaultSleep;
  }

  setDelayMs(delayMs: number): void {
    this.delayMs = Math.max(this.delayMs, delayMs);
  }

  async schedule<T>(hostname: string, work: () => Promise<T>): Promise<T> {
    const host = hostname.toLowerCase();
    await this.acquire(host);
    try {
      return await work();
    } finally {
      this.release(host);
    }
  }

  private state(host: string): HostState {
    const existing = this.hosts.get(host);
    if (existing) return existing;
    const created: HostState = { active: 0, lastStartedAt: 0, queue: [] };
    this.hosts.set(host, created);
    return created;
  }

  private async acquire(host: string): Promise<void> {
    const state = this.state(host);
    if (state.active >= this.concurrency) {
      await new Promise<void>((resolve) => {
        state.queue.push(resolve);
      });
    }
    state.active += 1;
    const waitMs = Math.max(0, state.lastStartedAt + this.delayMs - this.now());
    if (waitMs > 0) {
      await this.sleep(waitMs);
    }
    state.lastStartedAt = this.now();
  }

  private release(host: string): void {
    const state = this.state(host);
    state.active = Math.max(0, state.active - 1);
    const next = state.queue.shift();
    if (next) next();
  }
}

export const sharedHostPoliteness = new HostPolitenessGate();

export function parseRetryAfterMs(
  value: string | null | undefined,
  now = Date.now(),
  capMs = MAX_RETRY_AFTER_MS,
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.min(capMs, Math.max(0, Math.round(Number(trimmed) * 1_000)));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return null;
  return Math.min(capMs, Math.max(0, dateMs - now));
}

export function retryBackoffMs(
  attempt: number,
  retryAfterMs: number | null,
): number {
  if (retryAfterMs !== null) return retryAfterMs;
  return Math.min(MAX_RETRY_AFTER_MS, 500 * 2 ** Math.max(0, attempt));
}

export function isRetryableStatus(statusCode: number): boolean {
  return statusCode === 429 || statusCode === 503;
}
