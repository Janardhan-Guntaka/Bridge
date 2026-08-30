import type { VercelRequest, VercelResponse } from "@vercel/node";
import { optionalAuth } from "../lib/auth-middleware";
import { cacheGet, cacheSet, feedCacheKey } from "../lib/redis";
import { rankEvents } from "../lib/ranker";
import { isExpired, type FeedCandidate } from "../lib/scorers";
import { getSupabaseServer } from "../lib/supabase-server";
import { feedRequestSchema } from "../schemas/api";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const parsed = feedRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { lat, lng, radius_km, category } = parsed.data;
  const supabase = getSupabaseServer();

  // Block-filtering is per-viewer, so authenticated requests bypass the
  // shared geo-grid cache (it has no viewer dimension) to avoid leaking one
  // viewer's blocked-filtered feed to another viewer in the same grid cell.
  const auth = await optionalAuth(req);

  if (!auth) {
    const cacheKey = feedCacheKey(lat, lng, category, radius_km);
    const cached = await cacheGet<{ events: ReturnType<typeof rankEvents> }>(cacheKey);
    if (cached) {
      // Re-filter in case cached entries expired since write
      const live = {
        events: cached.events.filter((e) => !isExpired(e.expires_at)),
        cached: true as const,
      };
      return res.status(200).json(live);
    }

    const { data: candidates, error } = await supabase.rpc("get_feed_candidates", {
      p_lat: lat,
      p_lng: lng,
      p_radius_km: radius_km,
      p_category: category ?? undefined,
      p_user_id: undefined,
    });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const liveCandidates = ((candidates ?? []) as FeedCandidate[]).filter(
      (c) => !isExpired(c.expires_at)
    );
    const events = rankEvents(liveCandidates, null);
    const response = { events, cached: false };
    await cacheSet(cacheKey, response);

    return res.status(200).json(response);
  }

  const { data: candidates, error } = await supabase.rpc("get_feed_candidates", {
    p_lat: lat,
    p_lng: lng,
    p_radius_km: radius_km,
    p_category: category ?? undefined,
    p_user_id: auth.userId,
  });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("interests")
    .eq("id", auth.userId)
    .single();
  const viewerProfile = profile ?? null;

  const liveCandidates = ((candidates ?? []) as FeedCandidate[]).filter(
    (c) => !isExpired(c.expires_at)
  );
  const events = rankEvents(liveCandidates, viewerProfile);

  return res.status(200).json({ events, cached: false });
}
