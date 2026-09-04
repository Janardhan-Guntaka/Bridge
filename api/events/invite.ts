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
import { confirmResponseSchema, inviteRequestSchema } from "../../schemas/api";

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

  const parsed = inviteRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  // Scoped by user: the key is client-supplied, so an unscoped namespace lets one
  // user's key collide with another's and silently swallow the second write.
  const scopedKey = idempotencyKey ? `invite:${auth.userId}:${idempotencyKey}` : null;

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

  const { event_id, user_id } = parsed.data;
  const supabase = getSupabaseServer();

  const { data: event } = await supabase
    .from("events")
    .select("id, poster_id, title, activity_emoji, expires_at, status")
    .eq("id", event_id)
    .single();

  if (!event) {
    return res.status(404).json({ error: "Event not found" });
  }

  if (event.poster_id !== auth.userId) {
    return res.status(403).json({ error: "Only the Host can send invites" });
  }

  if (new Date(event.expires_at).getTime() <= Date.now()) {
    return res.status(400).json({ error: "Ping has expired" });
  }

  if (!["open", "full"].includes(event.status)) {
    return res.status(400).json({ error: "Ping is no longer active" });
  }

  const { data: like, error: likeError } = await supabase
    .from("event_likes")
    .update({ status: "invited" })
    .eq("event_id", event_id)
    .eq("user_id", user_id)
    .eq("status", "liked")
    .select()
    .single();

  if (likeError || !like) {
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(404).json({ error: "Like not found or already processed" });
  }

  // The like was already the request to join and this invite is the Host
  // accepting it, so a third round trip asking the Joiner to confirm again was
  // pure friction on a ping that expires in minutes. Claim the spot here.
  //
  // confirm_event_spot still runs every safety check -- capacity, cooldown,
  // the invited-status gate -- and creates the group chat on first join, so
  // nothing is skipped; the Joiner simply no longer has to tap twice.
  const { data: confirmResult, error: confirmError } = await supabase.rpc(
    "confirm_event_spot",
    { p_event_id: event_id, p_user_id: user_id }
  );

  if (confirmError) {
    await supabase
      .from("event_likes")
      .update({ status: "liked" })
      .eq("event_id", event_id)
      .eq("user_id", user_id);
    if (scopedKey) await releaseIdempotencyKey(scopedKey);
    return res.status(500).json({ error: confirmError.message });
  }

  const confirmed = confirmResponseSchema.safeParse(confirmResult);

  if (!confirmed.success || !confirmed.data.success) {
    // Put the like back so the Host can retry, or pick someone else, instead of
    // leaving a row stuck in `invited` that nothing will ever move on.
    await supabase
      .from("event_likes")
      .update({ status: "liked" })
      .eq("event_id", event_id)
      .eq("user_id", user_id);
    if (scopedKey) await releaseIdempotencyKey(scopedKey);

    const reason = confirmed.success ? confirmed.data.error : "invalid_rpc_response";
    return res.status(400).json({ error: reason ?? "could_not_add_joiner" });
  }

  await supabase.from("notifications").insert({
    user_id,
    type: "spot_confirmed",
    title: `${event.activity_emoji} You're in`,
    body: `${event.title} — you've got a spot. Chat with the Host to meet up.`,
    data: {
      event_id,
      chat_id: confirmed.data.chat_id,
      role: "joiner",
      host_id: event.poster_id,
    },
  });

  const payload = {
    success: true,
    like: { ...like, status: "confirmed" },
    role: "joiner",
    chat_id: confirmed.data.chat_id,
    is_first: confirmed.data.is_first,
  };
  if (scopedKey) await saveIdempotentResponse(scopedKey, 200, payload);
  return res.status(200).json(payload);
}
