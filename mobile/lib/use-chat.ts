import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { MessageRow } from "./types";

type ChatState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; messages: MessageRow[] };

export function useChat(chatId: string) {
  const [state, setState] = useState<ChatState>({ status: "loading" });

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: true });

    if (error) {
      setState({ status: "error", message: error.message });
      return;
    }
    setState({ status: "ready", messages: data ?? [] });
  }, [chatId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const channel = supabase
      .channel(`chat:${chatId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `chat_id=eq.${chatId}`,
        },
        (payload) => {
          const row = payload.new as MessageRow;
          setState((prev) => {
            if (prev.status !== "ready") return prev;
            if (prev.messages.some((m) => m.id === row.id)) return prev;
            return { status: "ready", messages: [...prev.messages, row] };
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [chatId]);

  const send = useCallback(
    async (senderId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const { error } = await supabase.from("messages").insert({
        chat_id: chatId,
        sender_id: senderId,
        body: trimmed,
      });
      if (error) throw new Error(error.message);
    },
    [chatId]
  );

  return { state, reload, send };
}
