import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  isAuthError,
  requireAuth,
  requirePhoneVerified,
} from "../../lib/auth-middleware";
import {
  claimIdempotencyKey,
  releaseIdempotencyKey,
  saveIdempotentResponse,
} from "../../lib/redis";
import { getSupabaseServer } from "../../lib/supabase-server";
import { likeRequestSchema } from "../../schemas/api";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireAuth(req);
  if (isAuthError(auth)) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const unverified = requirePhoneVerified(auth);
  if (unverified) {
    return res.status(unverified.status).json({ error: unverified.error });
  }

  const parsed = likeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  // Scoped by user: the key is client-supplied, so an unscoped namespace lets one
  // user's key collide with another's and silently swallow the second write.
  const scopedKey = idempotencyKey ? `like:${auth.userId}:${idempotencyKey}` : null;

  if (scopedKey) {
    const claim = await claimIdempotencyKey(scopedKey);
    if (claim.outcome === "replay") {
      if (claim.response) {
        return res.status(claim.response.status).json(claim.response.body);
      }
      // First request still in flight — nothing to replay yet.
      return res.status(409).json({ error: "Request already in progress", duplicate: true });
    }
  }

  const { event_id } = parsed.data;
  const supabase = getSupabaseServer();

  const { data: event } = await supabase
    .from("events")
    .select("id, poster_id, status, expires_at")
    .eq("id", event_id)
    .single();

  if (!event) {
    return res.status(404).json({ error: "Event not found" });
  }

  if (event.poster_id === auth.userId) {
    return res.status(400).json({ error: "Host cannot like their own ping" });
  }

  if (new Date(event.expires_at).getTime() <= Date.now()) {
    return res.status(400).json({ error: "Ping has expired" });
  }

  if (event.status !== "open") {
    return res.status(400).json({ error: "Ping is not open" });
  }

  const { data, error } = await supabase
    .from("event_likes")
    .upsert(
      {
        event_id,
        user_id: auth.userId,
        status: "liked",
        // Store the user-scoped key: `event_likes.idempotency_key` carries a
        // GLOBAL unique constraint, so a raw client key collides across users.
        idempotency_key: scopedKey,
      },
      { onConflict: "event_id,user_id" }
    )
    .select()
    .single();

  if (error) {
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(500).json({ error: error.message });
  }

  const payload = { success: true, like: data };
  if (scopedKey) await saveIdempotentResponse(scopedKey, 200, payload);
  return res.status(200).json(payload);
}
