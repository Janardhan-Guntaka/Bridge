import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verifyWebhookSecret } from "../../lib/auth-middleware";
import { inngest } from "../../inngest/client";
import { getSupabaseServer } from "../../lib/supabase-server";
import { webhookPayloadSchema } from "../../schemas/api";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!verifyWebhookSecret(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const parsed = webhookPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const payload = parsed.data;
  const supabase = getSupabaseServer();

  if (payload.type === "INSERT" && payload.table === "event_members" && payload.record) {
    const record = payload.record as { event_id: string; user_id: string };

    await inngest.send({
      name: "bridge/push.send",
      data: {
        user_ids: [record.user_id],
        title: "You're in as Joiner!",
        body: "Your spot is confirmed. Chat with the Host to meet up.",
        data: { event_id: record.event_id, type: "spot_confirmed", role: "joiner" },
      },
    });
  }

  if (payload.type === "INSERT" && payload.table === "messages" && payload.record) {
    const record = payload.record as { chat_id: string; sender_id: string; body: string };

    const { data: chat } = await supabase
      .from("chats")
      .select("event_id")
      .eq("id", record.chat_id)
      .single();

    if (chat) {
      const { data: members } = await supabase
        .from("event_members")
        .select("user_id")
        .eq("event_id", chat.event_id)
        .neq("user_id", record.sender_id);

      const { data: event } = await supabase
        .from("events")
        .select("poster_id")
        .eq("id", chat.event_id)
        .single();

      const userIds = [
        ...(members ?? []).map((m) => m.user_id),
        ...(event && event.poster_id !== record.sender_id ? [event.poster_id] : []),
      ];

      if (userIds.length > 0) {
        await inngest.send({
          name: "bridge/push.send",
          data: {
            user_ids: [...new Set(userIds)],
            title: "New message",
            body: record.body.slice(0, 100),
            data: { chat_id: record.chat_id, type: "message" },
          },
        });
      }
    }
  }

  // pg_cron expire_events() sets status → completed; fire trust + ratings once
  if (payload.type === "UPDATE" && payload.table === "events" && payload.record) {
    const record = payload.record as { id: string; status: string };
    const old = payload.old_record as { status?: string } | null;
    const transitionedToCompleted =
      record.status === "completed" && old?.status !== "completed";

    if (transitionedToCompleted) {
      await inngest.send({
        name: "bridge/meetup.complete",
        data: { event_id: record.id },
      });
    }
  }

  if (payload.type === "INSERT" && payload.table === "reports" && payload.record) {
    const record = payload.record as { id: string; reported_id: string };
    await supabase.from("audit_log").insert({
      action: "report_created",
      target_type: "report",
      target_id: record.id,
      metadata: { reported_id: record.reported_id },
    });
  }

  return res.status(200).json({ received: true });
}
