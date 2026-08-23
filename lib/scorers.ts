export interface FeedCandidate {
  id: string;
  poster_id: string;
  title: string;
  description: string | null;
  category: string;
  activity_emoji: string;
  place_name: string;
  starts_at: string;
  expires_at: string;
  max_spots: number;
  spots_filled: number;
  distance_km: number;
  poster_interests: string[];
  created_at: string;
}

export interface ViewerProfile {
  interests: string[];
}

/** Closer = higher score (0–1). Max distance assumed 50km. */
export function scoreDistance(distanceKm: number, maxKm = 50): number {
  return Math.max(0, 1 - distanceKm / maxKm);
}

/**
 * TTL pulse: events expiring sooner score higher (0–1).
 * Window: next 4 hours — aggressive short-horizon ranking for spontaneous pings.
 */
export function scoreTtlRemaining(expiresAt: string, now = new Date()): number {
  const expires = new Date(expiresAt).getTime();
  const ms = expires - now.getTime();
  if (ms <= 0) return 0;
  const fourHours = 4 * 60 * 60 * 1000;
  // Invert: less time left → higher score; clamp to [0,1]
  return Math.max(0, Math.min(1, 1 - ms / fourHours));
}

/** Jaccard similarity of interest tags. */
export function scoreInterests(
  posterInterests: string[],
  viewerInterests: string[]
): number {
  if (posterInterests.length === 0 || viewerInterests.length === 0) return 0;
  const a = new Set(posterInterests.map((i) => i.toLowerCase()));
  const b = new Set(viewerInterests.map((i) => i.toLowerCase()));
  const intersection = [...a].filter((x) => b.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

/** More open spots = higher fill urgency for the viewer. */
export function scoreSpotsUrgency(maxSpots: number, spotsFilled: number): number {
  if (maxSpots <= 0) return 0;
  const remaining = maxSpots - spotsFilled;
  return remaining / maxSpots;
}

/** True when the ping has already expired. */
export function isExpired(expiresAt: string, now = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}
