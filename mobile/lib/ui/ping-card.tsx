import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDistanceKm, spotsLabel } from "../format";
import type { RankedEvent } from "../types";
import { color, radius, space, type } from "../theme";
import { FuseBar } from "./fuse-bar";

type Props = {
  event: RankedEvent;
  onPress: () => void;
};

export function PingCard({ event, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${event.activity_emoji} ${event.title}. ${spotsLabel(event.spots_filled, event.max_spots)}. ${formatDistanceKm(event.distance_km)} away.`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Text style={styles.emoji} accessibilityElementsHidden>
        {event.activity_emoji}
      </Text>
      <View style={styles.body}>
        <Text style={styles.kicker}>{event.category}</Text>
        <Text style={styles.title} numberOfLines={2}>
          {event.title}
        </Text>
        <Text style={styles.meta}>
          {formatDistanceKm(event.distance_km)} · {event.place_name} ·{" "}
          {spotsLabel(event.spots_filled, event.max_spots)}
        </Text>
        <FuseBar startsAt={event.starts_at} expiresAt={event.expires_at} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    padding: space.md,
    flexDirection: "row",
    gap: space.md,
    borderWidth: 1,
    borderColor: color.line,
  },
  pressed: { opacity: 0.88 },
  emoji: { fontSize: 48, lineHeight: 56, width: 64, textAlign: "center" },
  body: { flex: 1, gap: 4 },
  kicker: {
    fontFamily: type.mono,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: color.radio,
  },
  title: {
    fontFamily: type.bodyBold,
    fontSize: 20,
    color: color.ink,
  },
  meta: {
    fontFamily: type.body,
    fontSize: 14,
    color: color.inkMuted,
    marginBottom: 4,
  },
});
