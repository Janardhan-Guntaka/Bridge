import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isAuthError, requireAuth } from "../../lib/auth-middleware";
import { checkIdempotency } from "../../lib/redis";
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

  const parsed = confirmRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const idempotencyKey = req.headers["idempotency-key"] as string | undefined;
  if (idempotencyKey) {
    const isDuplicate = await checkIdempotency(`confirm:${idempotencyKey}`);
    if (isDuplicate) {
      return res.status(200).json({ success: true, duplicate: true });
    }
  }

  const { event_id } = parsed.data;
  const supabase = getSupabaseServer();

  const { data: result, error } = await supabase.rpc("confirm_event_spot", {
    p_event_id: event_id,
    p_user_id: auth.userId,
  });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const response = confirmResponseSchema.safeParse(result);
  if (!response.success) {
    return res.status(500).json({ error: "Invalid RPC response" });
  }

  if (!response.data.success) {
    return res.status(400).json(response.data);
  }

  if (response.data.is_first) {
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
  }

  return res.status(200).json({ ...response.data, role: "joiner" });
}
