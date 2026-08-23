import {
  isExpired,
  scoreDistance,
  scoreInterests,
  scoreSpotsUrgency,
  scoreTtlRemaining,
  type FeedCandidate,
  type ViewerProfile,
} from "./scorers";

export interface RankedEvent extends FeedCandidate {
  score: number;
  score_breakdown: {
    ttl: number;
    distance: number;
    interests: number;
    spots: number;
  };
}

/** TTL-first ranking for ephemeral student-gap pings. */
const WEIGHTS = {
  ttl: 0.4,
  distance: 0.3,
  interests: 0.2,
  spots: 0.1,
} as const;

export function rankEvents(
  candidates: FeedCandidate[],
  viewer: ViewerProfile | null
): RankedEvent[] {
  const viewerInterests = viewer?.interests ?? [];
  const now = new Date();

  return candidates
    .filter((event) => !isExpired(event.expires_at, now))
    .map((event) => {
      const breakdown = {
        ttl: scoreTtlRemaining(event.expires_at, now),
        distance: scoreDistance(event.distance_km),
        interests: scoreInterests(event.poster_interests, viewerInterests),
        spots: scoreSpotsUrgency(event.max_spots, event.spots_filled),
      };

      const score =
        breakdown.ttl * WEIGHTS.ttl +
        breakdown.distance * WEIGHTS.distance +
        breakdown.interests * WEIGHTS.interests +
        breakdown.spots * WEIGHTS.spots;

      return { ...event, score, score_breakdown: breakdown };
    })
    .sort((a, b) => b.score - a.score);
}
