import { inngest } from "../client";
import { getSupabaseServer } from "../../lib/supabase-server";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

interface ExpoPushTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

export const pushSend = inngest.createFunction(
  { id: "push-send", retries: 3 },
  { event: "bridge/push.send" },
  async ({ event, step }) => {
    const { user_ids, title, body, data } = event.data;
    const supabase = getSupabaseServer();

    const tokens = await step.run("fetch-tokens", async () => {
      const { data: rows } = await supabase
        .from("push_tokens")
        .select("token, user_id")
        .in("user_id", user_ids);
      return rows ?? [];
    });

    if (tokens.length === 0) {
      return { sent: 0, invalid: 0 };
    }

    const messages: ExpoPushMessage[] = tokens.map((t) => ({
      to: t.token,
      title,
      body,
      data,
    }));

    const result = await step.run("send-push", async () => {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(messages),
      });

      if (!response.ok) {
        throw new Error(`Expo push failed: ${response.status}`);
      }

      return (await response.json()) as { data: ExpoPushTicket[] };
    });

    const invalidTokens: string[] = [];
    const tickets = result.data ?? [];

    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      if (
        ticket.status === "error" &&
        ticket.details?.error === "DeviceNotRegistered"
      ) {
        invalidTokens.push(tokens[i].token);
      }
    }

    if (invalidTokens.length > 0) {
      await step.run("clean-invalid-tokens", async () => {
        await supabase.from("push_tokens").delete().in("token", invalidTokens);
      });
    }

    return {
      sent: tokens.length - invalidTokens.length,
      invalid: invalidTokens.length,
    };
  }
);
