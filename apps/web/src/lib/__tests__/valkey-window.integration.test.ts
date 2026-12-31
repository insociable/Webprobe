import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getValkey, incrementWindowCounter } from "../valkey";

const describeRedis =
  process.env.RUN_REDIS_INTEGRATION === "1" ? describe : describe.skip;

describeRedis("Valkey window counter", () => {
  it("sets an expiry in the same atomic increment", async () => {
    const key = `test-window:${randomUUID()}`;
    const redis = getValkey();
    if (!redis) throw new Error("REDIS_URL is required");
    if (redis.status === "wait") await redis.connect();

    expect(await incrementWindowCounter(key, 30)).toBe(1);
    const ttl = await redis.ttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);

    await redis.persist(key);
    expect(await redis.ttl(key)).toBe(-1);
    expect(await incrementWindowCounter(key, 30)).toBe(2);
    expect(await redis.ttl(key)).toBeGreaterThan(0);

    await redis.del(key);
  });
});
