import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verifyCronSecret } from "../../lib/auth-middleware";
import { inngest } from "../../inngest/client";
import { getSupabaseServer } from "../../lib/supabase-server";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!verifyCronSecret(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const supabase = getSupabaseServer();
  const now = new Date();

  // Pings are ephemeral: `create_event_ping` sets starts_at = now(), so a ping
  // never sits in the future and the only meaningful deadline is expires_at.
  // Warn while 15-30 minutes remain; the cron runs every 15 minutes, so a
  // 15-minute-wide window gives each ping exactly one reminder.
  const windowStart = new Date(now.getTime() + 15 * 60 * 1000);
  const windowEnd = new Date(now.getTime() + 30 * 60 * 1000);

  const { data: events, error } = await supabase
    .from("events")
    .select("id, title, expires_at, poster_id")
    .gte("expires_at", windowStart.toISOString())
    .lt("expires_at", windowEnd.toISOString())
    .in("status", ["open", "full"]);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  let sent = 0;
  for (const event of events ?? []) {
    const { data: members } = await supabase
      .from("event_members")
      .select("user_id")
      .eq("event_id", event.id);

    const userIds = [
      event.poster_id,
      ...(members ?? []).map((m) => m.user_id),
    ];

    if (userIds.length > 0) {
      await inngest.send({
        name: "bridge/push.send",
        data: {
          user_ids: [...new Set(userIds)],
          title: "Ping ending soon",
          body: `${event.title} wraps up in about 20 minutes`,
          data: { event_id: event.id, type: "event_reminder" },
        },
      });
      sent++;
    }
  }

  return res.status(200).json({ success: true, events_processed: sent });
}
