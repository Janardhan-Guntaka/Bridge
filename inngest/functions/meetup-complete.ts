import { inngest } from "../client";
import { getSupabaseServer } from "../../lib/supabase-server";

/**
 * Fires when an event transitions to status = completed
 * (typically via pg_cron expire_events → Supabase webhook).
 * Scores trust for Host + Joiners and sends rating prompts.
 */
export const meetupComplete = inngest.createFunction(
  { id: "meetup-complete", retries: 3 },
  { event: "bridge/meetup.complete" },
  async ({ event, step }) => {
    const { event_id } = event.data;
    const supabase = getSupabaseServer();

    const evt = await step.run("fetch-event", async () => {
      const { data } = await supabase
        .from("events")
        .select("id, title, activity_emoji, poster_id")
        .eq("id", event_id)
        .single();
      return data;
    });

    if (!evt) {
      return { processed: 0, reason: "event_not_found" };
    }

    const joiners = await step.run("fetch-joiners", async () => {
      const { data } = await supabase
        .from("event_members")
        .select("user_id")
        .eq("event_id", event_id);
      return data ?? [];
    });

    // Host (poster) + Joiners (members)
    const participantIds = [
      evt.poster_id,
      ...joiners.map((j) => j.user_id).filter((id) => id !== evt.poster_id),
    ];

    const reactions = await step.run("fetch-reactions", async () => {
      const { data } = await supabase
        .from("meetup_reactions")
        .select("to_user_id, reaction")
        .eq("event_id", event_id);
      return data ?? [];
    });

    await step.run("apply-trust-scores", async () => {
      const attended = new Set<string>();
      const noShows = new Set<string>();

      for (const r of reactions) {
        if (r.reaction === "attended" || r.reaction === "great") {
          attended.add(r.to_user_id);
        } else if (r.reaction === "no_show") {
          noShows.add(r.to_user_id);
        }
      }

      for (const userId of participantIds) {
        if (noShows.has(userId)) {
          await supabase.rpc("apply_no_show_penalty", {
            p_user_id: userId,
            p_event_id: event_id,
          });
        } else {
          // Default +10 for Host and Joiners who weren't marked no-show
          await supabase.rpc("apply_attended_bonus", {
            p_user_id: userId,
            p_event_id: event_id,
          });
        }
      }
    });

    await step.run("create-rating-notifications", async () => {
      const label = `${evt.activity_emoji} ${evt.title}`;
      for (const userId of participantIds) {
        const role = userId === evt.poster_id ? "host" : "joiner";
        await supabase.from("notifications").insert({
          user_id: userId,
          type: "rating_prompt",
          title: "How was this ping?",
          body: `Rate your experience as ${role === "host" ? "Host" : "Joiner"}: ${label}`,
          data: { event_id, role },
        });
      }
    });

    await step.run("notify-participants", async () => {
      await inngest.send({
        name: "bridge/push.send",
        data: {
          user_ids: participantIds,
          title: "Ping wrapped up",
          body: `How was ${evt.title}? Rate your Host & Joiners.`,
          data: { event_id, type: "rating_prompt" },
        },
      });
    });

    return {
      processed: participantIds.length,
      host_id: evt.poster_id,
      joiner_count: joiners.length,
    };
  }
);
