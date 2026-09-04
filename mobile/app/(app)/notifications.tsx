import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNotifications } from "@/lib/use-notifications";
import { color, space, type } from "@/lib/theme";
import { ScreenState } from "@/lib/ui/screen-state";

export default function NotificationsScreen() {
  const { state, reload, markRead } = useNotifications();
  const router = useRouter();

  if (state.status !== "ready") {
    return (
      <ScreenState
        status={state.status}
        title={state.status === "empty" ? "Inbox is clear" : undefined}
        message={
          state.status === "empty"
            ? "Invites and reminders will land here."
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
        const data = (item.data ?? {}) as { event_id?: string; chat_id?: string };
        return (
          <Pressable
            key={item.id}
            onPress={() => {
              void markRead(item.id);
              // Someone asking to join is only actionable from the queue, so
              // send the Host straight there rather than to the ping detail.
              if (item.type === "join_request" && data.event_id) {
                router.push(`/(app)/ping/${data.event_id}/queue`);
                return;
              }
              if (data.chat_id) {
                router.push(`/(app)/chat/${data.chat_id}`);
                return;
              }
              if (data.event_id) {
                router.push(`/(app)/ping/${data.event_id}`);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}. ${item.body}`}
            style={[styles.row, !item.read_at && styles.unread]}
          >
            <View style={styles.copy}>
              <Text style={styles.type}>{item.type.replace("_", " ")}</Text>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.body}>{item.body}</Text>
            </View>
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
    borderWidth: 1,
    borderColor: color.line,
  },
  unread: { borderColor: color.flare },
  copy: { gap: 4 },
  type: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: color.radio,
  },
  title: { fontFamily: type.bodyBold, fontSize: 17, color: color.ink },
  body: { fontFamily: type.body, fontSize: 15, color: color.inkMuted },
});
