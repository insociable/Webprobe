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

const incrementWindowScript = `
local count = redis.call("INCR", KEYS[1])
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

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
    const count = await redis.eval(
      incrementWindowScript,
      1,
      key,
      String(windowSeconds),
    );
    return typeof count === "number" ? count : Number(count);
  } catch {
    redis.disconnect();
    client = null;
    return null;
  }
}
