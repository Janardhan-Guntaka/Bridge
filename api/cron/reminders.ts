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
  const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
  const windowStart = new Date(oneHourFromNow.getTime() - 15 * 60 * 1000);

  const { data: events, error } = await supabase
    .from("events")
    .select("id, title, starts_at, poster_id")
    .gte("starts_at", windowStart.toISOString())
    .lte("starts_at", oneHourFromNow.toISOString())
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
          title: "Event starting soon",
          body: `${event.title} starts in about an hour`,
          data: { event_id: event.id, type: "event_reminder" },
        },
      });
      sent++;
    }
  }

  return res.status(200).json({ success: true, events_processed: sent });
}
