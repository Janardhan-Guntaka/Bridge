import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isAuthError, requireAuth } from "../../lib/auth-middleware";
import { checkIdempotency } from "../../lib/redis";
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

  const parsed = likeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  if (idempotencyKey) {
    const isDuplicate = await checkIdempotency(`like:${idempotencyKey}`);
    if (isDuplicate) {
      return res.status(200).json({ success: true, duplicate: true });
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
        idempotency_key: idempotencyKey ?? null,
      },
      { onConflict: "event_id,user_id" }
    )
    .select()
    .single();

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ success: true, like: data });
}
