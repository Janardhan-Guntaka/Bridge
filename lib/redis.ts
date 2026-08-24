import { Redis } from "@upstash/redis";

const FEED_CACHE_TTL = 30;
const IDEMPOTENCY_TTL = 86400; // 24 hours

let redis: Redis | null = null;

function getRedis(): Redis {
  if (redis) return redis;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error("Missing UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN");
  }

  redis = new Redis({ url, token });
  return redis;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    return await getRedis().get<T>(key);
  } catch {
    return null;
  }
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds = FEED_CACHE_TTL): Promise<void> {
  try {
    await getRedis().set(key, value, { ex: ttlSeconds });
  } catch {
    // Cache miss on failure — non-fatal
  }
}

export function feedCacheKey(lat: number, lng: number, category?: string | null): string {
  const gridLat = Math.round(lat * 100) / 100;
  const gridLng = Math.round(lng * 100) / 100;
  return `feed:${gridLat}:${gridLng}:${category ?? "all"}`;
}

/**
 * Returns true if this is a duplicate request (already processed).
 * Returns false and marks the key if this is the first request.
 * Degrades to "not a duplicate" when Redis is unreachable/unconfigured,
 * matching cacheGet/cacheSet's fail-open behavior — losing idempotency
 * protection is preferable to every write route 500ing.
 */
export async function checkIdempotency(key: string): Promise<boolean> {
  const redisKey = `idempotency:${key}`;
  try {
    const existing = await getRedis().get(redisKey);
    if (existing) return true;

    await getRedis().set(redisKey, "1", { ex: IDEMPOTENCY_TTL, nx: true });
    return false;
  } catch {
    return false;
  }
}

export async function pingRedis(): Promise<boolean> {
  try {
    const result = await getRedis().ping();
    return result === "PONG";
  } catch {
    return false;
  }
}

export { FEED_CACHE_TTL, IDEMPOTENCY_TTL };
