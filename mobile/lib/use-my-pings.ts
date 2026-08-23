import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { EventRow } from "./types";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; events: EventRow[] };

export function useMyPings(userId: string | undefined) {
  const [state, setState] = useState<State>({ status: "loading" });

  const reload = useCallback(async () => {
    if (!userId) return;
    setState({ status: "loading" });
    const { data, error } = await supabase
      .from("events")
      .select("*")
      .eq("poster_id", userId)
      .in("status", ["open", "full"])
      .order("expires_at", { ascending: true });

    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }
    if (!data || data.length === 0) {
      setState({ status: "empty" });
      return;
    }
    setState({ status: "ready", events: data });
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
