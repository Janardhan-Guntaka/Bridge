import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isAuthError, requireAuth } from "../../lib/auth-middleware";
import { checkIdempotency } from "../../lib/redis";
import { getSupabaseServer } from "../../lib/supabase-server";
import { createEventRequestSchema } from "../../schemas/api";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireAuth(req);
  if (isAuthError(auth)) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const parsed = createEventRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  if (idempotencyKey) {
    const isDuplicate = await checkIdempotency(`create:${idempotencyKey}`);
    if (isDuplicate) {
      return res.status(200).json({ success: true, duplicate: true });
    }
  }

  const {
    lat,
    lng,
    activity_emoji,
    category,
    duration_minutes,
    title,
    description,
    place_name,
    max_spots,
  } = parsed.data;

  const resolvedTitle = title ?? `${activity_emoji} ${category}`;
  const supabase = getSupabaseServer();

  const { data: event, error } = await supabase.rpc("create_event_ping", {
    p_host_id: auth.userId,
    p_lat: lat,
    p_lng: lng,
    p_activity_emoji: activity_emoji,
    p_category: category,
    p_duration_minutes: duration_minutes,
    p_title: resolvedTitle,
    p_description: description ?? undefined,
    p_place_name: place_name ?? "Nearby",
    p_max_spots: max_spots,
  });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(201).json({
    success: true,
    event,
    role: "host",
    expires_at: event?.expires_at,
  });
}
