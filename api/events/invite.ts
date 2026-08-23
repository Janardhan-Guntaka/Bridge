import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isAuthError, requireAuth } from "../../lib/auth-middleware";
import { checkIdempotency } from "../../lib/redis";
import { getSupabaseServer } from "../../lib/supabase-server";
import { inviteRequestSchema } from "../../schemas/api";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireAuth(req);
  if (isAuthError(auth)) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const parsed = inviteRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  if (idempotencyKey) {
    const isDuplicate = await checkIdempotency(`invite:${idempotencyKey}`);
    if (isDuplicate) {
      return res.status(200).json({ success: true, duplicate: true });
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
    return res.status(404).json({ error: "Like not found or already processed" });
  }

  await supabase.from("notifications").insert({
    user_id,
    type: "invite",
    title: `${event.activity_emoji} Host invited you`,
    body: `You're invited as a Joiner: ${event.title}`,
    data: { event_id, role: "joiner", host_id: event.poster_id },
  });

  return res.status(200).json({ success: true, like, role: "joiner" });
}
