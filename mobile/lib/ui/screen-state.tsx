import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { color, space, type } from "../theme";

type Props = {
  status: "loading" | "error" | "empty" | "location-denied";
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
};

const COPY: Record<Props["status"], { title: string; message: string }> = {
  loading: { title: "Tuning in", message: "Looking for live Pings around you." },
  error: { title: "Could not load", message: "Check your connection and try again." },
  empty: { title: "Quiet right now", message: "No live Pings nearby. Drop one if you have a free hour." },
  "location-denied": {
    title: "Location needed",
    message: "Bridge finds Pings from where you are. Turn on location to continue.",
  },
};

export function ScreenState({
  status,
  title,
  message,
  actionLabel,
  onAction,
}: Props) {
  const fallback = COPY[status];
  return (
    <View style={styles.wrap} accessibilityRole="summary">
      {status === "loading" ? (
        <ActivityIndicator color={color.radio} size="large" />
      ) : (
        <View style={styles.mark} accessibilityElementsHidden>
          <View style={styles.wick} />
        </View>
      )}
      <Text style={styles.title}>{title ?? fallback.title}</Text>
      <Text style={styles.message}>{message ?? fallback.message}</Text>
      {onAction && actionLabel ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.xl,
    gap: space.sm,
  },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: color.line,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 10,
    marginBottom: space.sm,
  },
  wick: {
    width: 4,
    height: 16,
    borderRadius: 2,
    backgroundColor: color.flare,
  },
  title: {
    fontFamily: type.display,
    fontSize: 28,
    color: color.ink,
    textAlign: "center",
  },
  message: {
    fontFamily: type.body,
    fontSize: 17,
    lineHeight: 24,
    color: color.inkMuted,
    textAlign: "center",
  },
  action: {
    marginTop: space.sm,
    backgroundColor: color.ink,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: 999,
  },
  pressed: { opacity: 0.8 },
  actionLabel: {
    fontFamily: type.bodyBold,
    color: color.paper,
    fontSize: 16,
  },
});
