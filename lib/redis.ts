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

export function feedCacheKey(
  lat: number,
  lng: number,
  category?: string | null,
  radiusKm?: number
): string {
  const gridLat = Math.round(lat * 100) / 100;
  const gridLng = Math.round(lng * 100) / 100;
  // radius must be part of the key: two viewers in the same grid cell asking for
  // 1km and 100km are not interchangeable, and the first writer would otherwise
  // serve the wrong result set to the second for the whole TTL.
  return `feed:${gridLat}:${gridLng}:${category ?? "all"}:${radiusKm ?? "def"}`;
}

export interface StoredResponse {
  status: number;
  body: unknown;
}

type IdempotencyClaim =
  | { outcome: "fresh" }
  | { outcome: "replay"; response: StoredResponse | null };

/**
 * Atomically claim an idempotency key.
 *
 * - `fresh`  — first time we have seen this key; the caller should do the work.
 * - `replay` — already claimed. `response` holds the original result when the
 *   first request finished, or null when it is still in flight.
 *
 * Fails OPEN: if Redis is unreachable we return `fresh` rather than throwing.
 * Losing dedupe is recoverable; refusing every write is not.
 */
export async function claimIdempotencyKey(key: string): Promise<IdempotencyClaim> {
  const redisKey = `idempotency:${key}`;

  try {
    // SET NX is the gate itself — a separate GET first would let two concurrent
    // requests both observe "absent" and both proceed.
    const claimed = await getRedis().set(
      redisKey,
      { pending: true },
      { ex: IDEMPOTENCY_TTL, nx: true }
    );

    if (claimed) return { outcome: "fresh" };

    const existing = await getRedis().get<{ pending?: boolean } & Partial<StoredResponse>>(
      redisKey
    );

    if (existing && typeof existing.status === "number") {
      return { outcome: "replay", response: { status: existing.status, body: existing.body } };
    }

    return { outcome: "replay", response: null };
  } catch {
    return { outcome: "fresh" };
  }
}

/** Record the result so a later replay of the same key returns the real resource. */
export async function saveIdempotentResponse(
  key: string,
  status: number,
  body: unknown
): Promise<void> {
  try {
    await getRedis().set(
      `idempotency:${key}`,
      { status, body },
      { ex: IDEMPOTENCY_TTL }
    );
  } catch {
    // Best effort — the write already succeeded; a lost record only costs dedupe.
  }
}

/** Release a claim so a failed request can be retried with the same key. */
export async function releaseIdempotencyKey(key: string): Promise<void> {
  try {
    await getRedis().del(`idempotency:${key}`);
  } catch {
    // Non-fatal: the key expires on its own.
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
