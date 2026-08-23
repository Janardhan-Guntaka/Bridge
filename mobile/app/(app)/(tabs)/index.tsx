import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFeed } from "@/lib/use-feed";
import { useSession } from "@/lib/session";
import { PING_CATEGORIES, color, space, type } from "@/lib/theme";
import { PingCard } from "@/lib/ui/ping-card";
import { ScreenState } from "@/lib/ui/screen-state";

export default function FeedScreen() {
  const { accessToken } = useSession();
  const [category, setCategory] = useState<string | null>(null);
  const { state, reload } = useFeed(accessToken, category);
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  async function onRefresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
        accessibilityRole="tablist"
      >
        <FilterChip
          label="All"
          selected={category === null}
          onPress={() => setCategory(null)}
        />
        {PING_CATEGORIES.map((item) => (
          <FilterChip
            key={item.id}
            label={`${item.emoji} ${item.label}`}
            selected={category === item.id}
            onPress={() => setCategory(item.id)}
          />
        ))}
      </ScrollView>

      {state.status === "ready" ? (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
        >
          {state.cached ? (
            <Text style={styles.cached}>Cached nearby — pull to refresh</Text>
          ) : null}
          {state.events.map((event) => (
            <PingCard
              key={event.id}
              event={event}
              onPress={() => router.push(`/(app)/ping/${event.id}`)}
            />
          ))}
        </ScrollView>
      ) : (
        <ScreenState
          status={state.status}
          message={
            state.status === "error" || state.status === "location-denied"
              ? state.message
              : undefined
          }
          actionLabel={state.status === "empty" ? "Drop a Ping" : "Try again"}
          onAction={
            state.status === "empty"
              ? () => router.push("/(app)/(tabs)/create")
              : () => void reload()
          }
        />
      )}
    </View>
  );
}

function FilterChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      style={[styles.chip, selected && styles.chipOn]}
    >
      <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: color.mist },
  filters: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: 8 },
  list: { padding: space.md, gap: space.md, paddingBottom: 40 },
  cached: {
    fontFamily: type.mono,
    fontSize: 11,
    color: color.inkMuted,
    letterSpacing: 0.6,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: color.ink,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "transparent",
  },
  chipOn: { backgroundColor: color.ink },
  chipLabel: { fontFamily: type.bodyBold, color: color.ink, fontSize: 14 },
  chipLabelOn: { color: color.paper },
});
