import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { EventRow, LikeRow, PublicProfile } from "./types";

type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "missing" }
  | {
      status: "ready";
      event: EventRow;
      host: PublicProfile | null;
      like: LikeRow | null;
    };

export function usePingDetail(eventId: string, userId: string | undefined) {
  const [state, setState] = useState<DetailState>({ status: "loading" });

  const reload = useCallback(async () => {
    if (!eventId) return;
    setState({ status: "loading" });
    const { data: event, error } = await supabase
      .from("events")
      .select("*")
      .eq("id", eventId)
      .maybeSingle();

    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }
    if (!event) {
      setState({ status: "missing" });
      return;
    }

    const [{ data: host }, likeResult] = await Promise.all([
      supabase
        .from("profiles_public")
        .select("*")
        .eq("id", event.poster_id)
        .maybeSingle(),
      userId
        ? supabase
            .from("event_likes")
            .select("*")
            .eq("event_id", eventId)
            .eq("user_id", userId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    setState({
      status: "ready",
      event,
      host: host ?? null,
      like: likeResult.data ?? null,
    });
  }, [eventId, userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!eventId) return;
    const channel = supabase
      .channel(`event-spots:${eventId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "events",
          filter: `id=eq.${eventId}`,
        },
        (payload) => {
          const next = payload.new as EventRow;
          setState((prev) =>
            prev.status === "ready" ? { ...prev, event: { ...prev.event, ...next } } : prev
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [eventId]);

  return { state, reload, setLike: (like: LikeRow | null) => {
    setState((prev) => (prev.status === "ready" ? { ...prev, like } : prev));
  } };
}
