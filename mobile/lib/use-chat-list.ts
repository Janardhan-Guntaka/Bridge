import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { ChatRow, EventRow } from "./types";

export type ChatListItem = ChatRow & { event: EventRow | null };

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty" }
  | { status: "ready"; items: ChatListItem[] };

export function useChatList() {
  const [state, setState] = useState<ListState>({ status: "loading" });

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    const { data: chats, error } = await supabase
      .from("chats")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }

    if (!chats || chats.length === 0) {
      setState({ status: "empty" });
      return;
    }

    const eventIds = chats.map((c) => c.event_id);
    const { data: events } = await supabase
      .from("events")
      .select("*")
      .in("id", eventIds);

    const byId = new Map((events ?? []).map((e) => [e.id, e]));
    setState({
      status: "ready",
      items: chats.map((chat) => ({
        ...chat,
        event: byId.get(chat.event_id) ?? null,
      })),
    });
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
