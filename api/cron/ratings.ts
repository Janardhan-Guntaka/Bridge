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
  const ninetyMinAgo = new Date(now.getTime() - 90 * 60 * 1000);
  const windowStart = new Date(ninetyMinAgo.getTime() - 30 * 60 * 1000);

  const { data: events, error } = await supabase
    .from("events")
    .select("id, title, starts_at")
    .gte("starts_at", windowStart.toISOString())
    .lte("starts_at", ninetyMinAgo.toISOString())
    .eq("status", "completed");

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  let sent = 0;
  for (const event of events ?? []) {
    const { data: members } = await supabase
      .from("event_members")
      .select("user_id")
      .eq("event_id", event.id);

    const userIds = (members ?? []).map((m) => m.user_id);
    if (userIds.length > 0) {
      await inngest.send({
        name: "bridge/push.send",
        data: {
          user_ids: userIds,
          title: "How was your meetup?",
          body: `Rate your experience at ${event.title}`,
          data: { event_id: event.id, type: "rating_prompt" },
        },
      });

      for (const userId of userIds) {
        await supabase.from("notifications").insert({
          user_id: userId,
          type: "rating_prompt",
          title: "How was your meetup?",
          body: `Rate your experience at ${event.title}`,
          data: { event_id: event.id },
        });
      }
      sent++;
    }
  }

  return res.status(200).json({ success: true, events_processed: sent });
}
