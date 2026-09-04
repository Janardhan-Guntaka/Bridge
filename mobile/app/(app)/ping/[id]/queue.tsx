import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { inviteJoiner, ApiError } from "@/lib/bridge-api";
import { useHostQueue } from "@/lib/use-host-queue";
import { useSession } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { QueuePerson } from "@/lib/ui/queue-person";
import { ScreenState } from "@/lib/ui/screen-state";

export default function QueueScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, accessToken } = useSession();
  const { state, reload } = useHostQueue(id, session?.user.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onInvite(userId: string) {
    if (!accessToken) return;
    setBusyId(userId);
    setError(null);
    try {
      await inviteJoiner({ event_id: id, user_id: userId }, accessToken);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Invite failed.");
    } finally {
      setBusyId(null);
    }
  }

  if (state.status !== "ready") {
    return (
      <ScreenState
        status={state.status === "empty" ? "empty" : state.status}
        title={state.status === "empty" ? "No likes yet" : undefined}
        message={
          state.status === "empty"
            ? "When someone asks to join, they show up here. Add them and they’re in."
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
      <Text style={styles.lede}>
        Warnings are for you as Host. Joiners never see their own trust score.
      </Text>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {state.rows.map((row) => (
        <QueuePerson
          key={row.like_id}
          row={row}
          busy={busyId === row.user_id}
          onInvite={row.status === "liked" ? () => void onInvite(row.user_id) : undefined}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.md, gap: space.sm, paddingBottom: 40 },
  lede: { fontFamily: type.body, fontSize: 15, color: color.inkMuted, lineHeight: 22 },
  error: { fontFamily: type.body, color: color.flare },
});
