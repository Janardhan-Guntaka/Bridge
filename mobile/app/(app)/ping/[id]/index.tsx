import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { confirmSpot, likePing, ApiError } from "@/lib/bridge-api";
import { isExpired, spotsLabel } from "@/lib/format";
import { usePingDetail } from "@/lib/use-ping-detail";
import { useSession } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { FuseBar } from "@/lib/ui/fuse-bar";
import { ScreenState } from "@/lib/ui/screen-state";

function paramId(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default function PingDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = paramId(params.id);
  const { session, accessToken } = useSession();
  const { state, reload, setLike } = usePingDetail(id, session?.user.id);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!id || state.status === "loading") {
    return <ScreenState status="loading" title="Opening Ping" />;
  }
  if (state.status === "missing") {
    return (
      <ScreenState
        status="empty"
        title="Ping gone"
        message="This Ping was removed or never existed."
        actionLabel="Back to feed"
        onAction={() => router.replace("/(app)/(tabs)")}
      />
    );
  }
  if (state.status === "error") {
    return (
      <ScreenState
        status="error"
        message={state.message}
        actionLabel="Try again"
        onAction={() => void reload()}
      />
    );
  }

  const { event, host, like } = state;
  const isHost = session?.user.id === event.poster_id;
  const expired = isExpired(event.expires_at);
  const full = event.status === "full" || event.spots_filled >= event.max_spots;
  const inactive = expired || event.status === "cancelled" || event.status === "completed";

  async function onLike() {
    if (!accessToken) return;
    setBusy(true);
    setError(null);
    try {
      const result = await likePing({ event_id: event.id }, accessToken);
      if (result.like) setLike(result.like);
      else await reload();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not like.");
    } finally {
      setBusy(false);
    }
  }

  async function onConfirm() {
    if (!accessToken) return;
    setBusy(true);
    setError(null);
    try {
      const result = await confirmSpot({ event_id: event.id }, accessToken);
      if (!result.success) {
        setError(result.error ?? "Could not confirm this spot.");
        return;
      }
      if (result.chat_id) {
        router.push(`/(app)/chat/${result.chat_id}`);
      } else {
        await reload();
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not confirm.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.emoji} accessibilityLabel={event.category}>
        {event.activity_emoji}
      </Text>
      <Text style={styles.kicker}>{event.category}</Text>
      <Text style={styles.title}>{event.title}</Text>
      <Text style={styles.place}>{event.place_name}</Text>
      <FuseBar startsAt={event.starts_at} expiresAt={event.expires_at} />
      <Text style={styles.spots}>{spotsLabel(event.spots_filled, event.max_spots)}</Text>
      {event.description ? <Text style={styles.body}>{event.description}</Text> : null}
      <Text style={styles.host}>Host · {host?.display_name ?? "Student"}</Text>

      {inactive ? (
        <Text style={styles.warn}>This Ping is no longer live.</Text>
      ) : null}

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      {isHost ? (
        <Button
          label="Open Joiner queue"
          onPress={() => router.push(`/(app)/ping/${event.id}/queue`)}
          accessibilityHint="See people who liked this Ping and send invites"
        />
      ) : like?.status === "invited" ? (
        <Button
          label={busy ? "Confirming…" : "Confirm your spot"}
          onPress={() => void onConfirm()}
          disabled={busy || inactive || full}
        />
      ) : like?.status === "confirmed" ? (
        <Text style={styles.note}>You're in as Joiner.</Text>
      ) : like?.status === "liked" ? (
        <Text style={styles.note}>Liked. Waiting for the Host to invite you.</Text>
      ) : (
        <Button
          label={busy ? "Liking…" : "Like this Ping"}
          onPress={() => void onLike()}
          disabled={busy || inactive}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.sm, paddingBottom: 48 },
  emoji: { fontSize: 72, textAlign: "center" },
  kicker: {
    fontFamily: type.mono,
    textAlign: "center",
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: color.radio,
    fontSize: 12,
  },
  title: {
    fontFamily: type.display,
    fontSize: 32,
    textAlign: "center",
    color: color.ink,
  },
  place: {
    fontFamily: type.body,
    textAlign: "center",
    color: color.inkMuted,
    fontSize: 16,
  },
  spots: { fontFamily: type.bodyBold, fontSize: 16, color: color.ink, marginTop: 8 },
  body: { fontFamily: type.body, fontSize: 17, lineHeight: 24, color: color.ink },
  host: { fontFamily: type.body, fontSize: 15, color: color.inkMuted },
  warn: { fontFamily: type.bodyBold, color: color.flare },
  error: { fontFamily: type.body, color: color.flare },
  note: { fontFamily: type.body, fontSize: 16, color: color.radio },
});
