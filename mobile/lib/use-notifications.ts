import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { NotificationRow } from "./types";

type NoteState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; items: NotificationRow[] };

export function useNotifications() {
  const [state, setState] = useState<NoteState>({ status: "loading" });

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }
    if (!data || data.length === 0) {
      setState({ status: "empty" });
      return;
    }
    setState({ status: "ready", items: data });
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const markRead = useCallback(async (id: string) => {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .is("read_at", null);
  }, []);

  return { state, reload, markRead };
}
