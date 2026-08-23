import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { QueueRow } from "./types";

type QueueState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; rows: QueueRow[] };

export function useHostQueue(eventId: string, posterId: string | undefined) {
  const [state, setState] = useState<QueueState>({ status: "loading" });

  const reload = useCallback(async () => {
    if (!posterId) {
      setState({ status: "error", message: "You need to be signed in." });
      return;
    }
    setState({ status: "loading" });
    const { data, error } = await supabase.rpc("get_queue_with_trust", {
      p_event_id: eventId,
      p_poster_id: posterId,
    });

    if (error) {
      setState({
        status: "error",
        message:
          error.message === "not_authorized"
            ? "Only the Host can see this queue."
            : error.message,
      });
      return;
    }

    const rows = data ?? [];
    if (rows.length === 0) {
      setState({ status: "empty" });
      return;
    }
    setState({ status: "ready", rows });
  }, [eventId, posterId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
