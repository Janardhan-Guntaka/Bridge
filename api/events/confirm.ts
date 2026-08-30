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
import { confirmRequestSchema, confirmResponseSchema } from "../../schemas/api";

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

  const parsed = confirmRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  // Scoped by user: the key is client-supplied, so an unscoped namespace lets one
  // user's key collide with another's and silently swallow the second write.
  const scopedKey = idempotencyKey ? `confirm:${auth.userId}:${idempotencyKey}` : null;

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

  const { data: result, error } = await supabase.rpc("confirm_event_spot", {
    p_event_id: event_id,
    p_user_id: auth.userId,
  });

  if (error) {
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(500).json({ error: error.message });
  }

  const response = confirmResponseSchema.safeParse(result);
  if (!response.success) {
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(500).json({ error: "Invalid RPC response" });
  }

  if (!response.data.success) {
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(400).json(response.data);
  }

  // Every confirmed Joiner gets this, not just the first. `is_first` reports
  // whether the group chat had to be created, which is a different question.
  const { data: event } = await supabase
    .from("events")
    .select("title, activity_emoji, poster_id")
    .eq("id", event_id)
    .single();

  if (event) {
    await supabase.from("notifications").insert({
      user_id: auth.userId,
      type: "spot_confirmed",
      title: `${event.activity_emoji} You're in as Joiner`,
      body: `Joined ${event.title}. Chat with the Host to meet up.`,
      data: {
        event_id,
        chat_id: response.data.chat_id,
        role: "joiner",
        host_id: event.poster_id,
      },
    });
  }

  const payload = { ...response.data, role: "joiner" };
  if (scopedKey) await saveIdempotentResponse(scopedKey, 200, payload);
  return res.status(200).json(payload);
}
