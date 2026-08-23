import { inngest } from "../client";
import { getSupabaseServer } from "../../lib/supabase-server";

export const reconnectWeekly = inngest.createFunction(
  { id: "reconnect-weekly", retries: 2 },
  { cron: "0 10 * * 1" },
  async ({ step }) => {
    const supabase = getSupabaseServer();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const pastEvents = await step.run("fetch-recent-events", async () => {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const { data } = await supabase
        .from("events")
        .select("id")
        .eq("status", "completed")
        .gte("starts_at", thirtyDaysAgo.toISOString());
      return data ?? [];
    });

    let suggestionsCreated = 0;
    const notifyUserIds: string[] = [];

    for (const event of pastEvents) {
      const pairs = await step.run(`pairs-${event.id}`, async () => {
        const { data: members } = await supabase
          .from("event_members")
          .select("user_id")
          .eq("event_id", event.id);

        if (!members || members.length < 2) return [];

        const pairs: { user_id: string; suggested_user_id: string }[] = [];
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            pairs.push({
              user_id: members[i].user_id,
              suggested_user_id: members[j].user_id,
            });
            pairs.push({
              user_id: members[j].user_id,
              suggested_user_id: members[i].user_id,
            });
          }
        }
        return pairs;
      });

      for (const pair of pairs) {
        const { error } = await supabase.from("reconnect_suggestions").upsert(
          {
            user_id: pair.user_id,
            suggested_user_id: pair.suggested_user_id,
            event_id: event.id,
            expires_at: expiresAt.toISOString(),
          },
          { onConflict: "user_id,suggested_user_id,event_id", ignoreDuplicates: true }
        );

        if (!error) {
          suggestionsCreated++;
          notifyUserIds.push(pair.user_id);
        }
      }
    }

    const uniqueUserIds = [...new Set(notifyUserIds)];
    if (uniqueUserIds.length > 0) {
      await step.run("send-push", async () => {
        await inngest.send({
          name: "bridge/push.send",
          data: {
            user_ids: uniqueUserIds,
            title: "Reconnect this week",
            body: "You have new people to reconnect with from past meetups",
            data: { type: "reconnect" },
          },
        });
      });
    }

    return { suggestions_created: suggestionsCreated, users_notified: uniqueUserIds.length };
  }
);
