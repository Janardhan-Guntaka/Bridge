import { Pressable, StyleSheet, Text, View } from "react-native";
import type { QueueRow, WarningTier } from "../types";
import { color, space, type } from "../theme";
import { Button } from "./button";

type Props = {
  row: QueueRow;
  busy?: boolean;
  onInvite?: () => void;
};

function tierLabel(tier: string): string | null {
  if (tier === "caution") return "Caution";
  if (tier === "low") return "Low trust";
  return null;
}

export function QueuePerson({ row, busy, onInvite }: Props) {
  const warning = tierLabel(row.warning_tier as WarningTier);
  const canInvite = row.status === "liked" && onInvite;

  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.name}>{row.display_name ?? "Student"}</Text>
        <Text style={styles.status}>{row.status}</Text>
        {warning ? (
          <View
            style={[
              styles.badge,
              row.warning_tier === "low" ? styles.low : styles.caution,
            ]}
            accessibilityRole="text"
            accessibilityLabel={row.warning_message ?? warning}
          >
            <Text style={styles.badgeText}>{warning}</Text>
          </View>
        ) : null}
        {row.warning_message ? (
          <Text style={styles.warn}>{row.warning_message}</Text>
        ) : null}
      </View>
      {canInvite ? (
        <View style={styles.action}>
          <Button
            label={busy ? "Adding…" : "Add to Ping"}
            onPress={onInvite}
            disabled={busy}
            accessibilityHint="Give this person a spot. They join straight away."
          />
        </View>
      ) : (
        <Pressable disabled style={styles.pill}>
          <Text style={styles.pillText}>{row.status}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    backgroundColor: color.surface,
    borderRadius: 16,
    padding: space.md,
    gap: space.sm,
    borderWidth: 1,
    borderColor: color.line,
  },
  copy: { gap: 4 },
  name: { fontFamily: type.bodyBold, fontSize: 18, color: color.ink },
  status: {
    fontFamily: type.mono,
    fontSize: 12,
    color: color.inkMuted,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 4,
  },
  caution: { backgroundColor: "#F6E7C1" },
  low: { backgroundColor: "#F8D0CC" },
  badgeText: { fontFamily: type.bodyBold, fontSize: 13, color: color.ink },
  warn: { fontFamily: type.body, fontSize: 14, color: color.inkMuted },
  action: { alignSelf: "flex-start", minWidth: 120 },
  pill: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: { fontFamily: type.mono, fontSize: 12, color: color.inkMuted },
});
