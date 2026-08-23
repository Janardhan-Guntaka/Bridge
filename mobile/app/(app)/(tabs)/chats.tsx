import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { formatTtl } from "@/lib/format";
import { useChatList } from "@/lib/use-chat-list";
import { color, space, type } from "@/lib/theme";
import { ScreenState } from "@/lib/ui/screen-state";

export default function ChatsScreen() {
  const { state, reload } = useChatList();
  const router = useRouter();

  if (state.status !== "ready") {
    return (
      <ScreenState
        status={state.status}
        title={state.status === "empty" ? "No chats yet" : undefined}
        message={
          state.status === "empty"
            ? "A chat opens when the first Joiner confirms a Ping."
            : state.status === "error"
              ? state.message
              : undefined
        }
        actionLabel={state.status === "error" ? "Try again" : undefined}
        onAction={state.status === "error" ? () => void reload() : undefined}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
    >
      {state.items.map((item) => {
        const event = item.event;
        return (
          <Pressable
            key={item.id}
            onPress={() => router.push(`/(app)/chat/${item.id}`)}
            accessibilityRole="button"
            accessibilityLabel={event ? `${event.activity_emoji} ${event.title}` : "Chat"}
            style={styles.row}
          >
            <Text style={styles.emoji}>{event?.activity_emoji ?? "💬"}</Text>
            <Text style={styles.title} numberOfLines={1}>
              {event?.title ?? "Ping chat"}
            </Text>
            <Text style={styles.ttl}>
              {event ? formatTtl(event.expires_at) : ""}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.md, gap: 10 },
  row: {
    backgroundColor: color.surface,
    borderRadius: 16,
    padding: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: color.line,
  },
  emoji: { fontSize: 28, width: 36, textAlign: "center" },
  title: { flex: 1, fontFamily: type.bodyBold, fontSize: 17, color: color.ink },
  ttl: { fontFamily: type.mono, fontSize: 12, color: color.inkMuted },
});
