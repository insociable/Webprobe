import { Redis } from "ioredis";

let client: Redis | null = null;

export function getValkey(): Redis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if (!client || client.status === "end") {
    client = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: 2_000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
  }
  return client;
}

export async function incrementWindowCounter(
  key: string,
  windowSeconds: number,
): Promise<number | null> {
  const redis = getValkey();
  if (!redis) return null;
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, windowSeconds);
    }
    return count;
  } catch {
    redis.disconnect();
    client = null;
    return null;
  }
}
