import { useRouter } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { createPing, ApiError } from "@/lib/bridge-api";
import { getDeviceCoords } from "@/lib/location";
import { useSession } from "@/lib/session";
import { DURATIONS_MINUTES, PING_CATEGORIES, color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { TextField } from "@/lib/ui/text-field";

export default function CreatePingScreen() {
  const { accessToken } = useSession();
  const router = useRouter();
  const [categoryId, setCategoryId] = useState<string>(PING_CATEGORIES[0].id);
  const [duration, setDuration] = useState<(typeof DURATIONS_MINUTES)[number]>(60);
  const [title, setTitle] = useState("");
  const [placeName, setPlaceName] = useState("");
  const [description, setDescription] = useState("");
  const [maxSpots, setMaxSpots] = useState(4);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const category = PING_CATEGORIES.find((c) => c.id === categoryId) ?? PING_CATEGORIES[0];

  async function onCreate() {
    if (!accessToken) {
      setError("Sign in to drop a Ping.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const coords = await getDeviceCoords();
      const result = await createPing(
        {
          lat: coords.lat,
          lng: coords.lng,
          activity_emoji: category.emoji,
          category: category.id,
          duration_minutes: duration,
          title: title.trim() || undefined,
          description: description.trim() || null,
          place_name: placeName.trim() || undefined,
          max_spots: maxSpots,
        },
        accessToken
      );
      if (result.event?.id) {
        router.push(`/(app)/ping/${result.event.id}`);
      } else if (result.duplicate) {
        setError("That Ping was already created.");
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not create Ping.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.lede}>
          You become the Host for this session. The Ping completes when the fuse burns out.
        </Text>

        <Text style={styles.label}>What</Text>
        <View style={styles.row}>
          {PING_CATEGORIES.map((item) => {
            const on = item.id === categoryId;
            return (
              <Pressable
                key={item.id}
                onPress={() => setCategoryId(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.emoji} ${item.label}`}
                style={[styles.emojiChip, on && styles.emojiChipOn]}
              >
                <Text style={styles.emoji}>{item.emoji}</Text>
                <Text style={[styles.emojiLabel, on && styles.onText]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Fuse</Text>
        <View style={styles.row}>
          {DURATIONS_MINUTES.map((mins) => {
            const on = mins === duration;
            const label = mins < 60 ? `${mins}m` : `${mins / 60}h`;
            return (
              <Pressable
                key={mins}
                onPress={() => setDuration(mins)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${label} duration`}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, on && styles.onText]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Spots</Text>
        <View style={styles.row}>
          {[2, 3, 4, 6, 8].map((n) => {
            const on = n === maxSpots;
            return (
              <Pressable
                key={n}
                onPress={() => setMaxSpots(n)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${n} spots`}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, on && styles.onText]}>{n}</Text>
              </Pressable>
            );
          })}
        </View>

        <TextField
          label="Title (optional)"
          value={title}
          onChangeText={setTitle}
          placeholder={`${category.emoji} ${category.label}`}
        />
        <TextField
          label="Place name (optional)"
          value={placeName}
          onChangeText={setPlaceName}
          placeholder="Nearby"
        />
        <TextField
          label="Details (optional)"
          value={description}
          onChangeText={setDescription}
          multiline
        />

        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <Button
          label={busy ? "Dropping…" : "Drop Ping"}
          onPress={() => void onCreate()}
          disabled={busy}
          accessibilityHint="Creates a live Ping at your current location"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: color.mist },
  content: { padding: space.md, gap: space.md, paddingBottom: 48 },
  lede: { fontFamily: type.body, fontSize: 16, lineHeight: 24, color: color.inkMuted },
  label: {
    fontFamily: type.monoBold,
    fontSize: 12,
    letterSpacing: 1.6,
    color: color.radio,
    textTransform: "uppercase",
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  emojiChip: {
    width: "23%",
    minWidth: 72,
    backgroundColor: color.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: color.line,
    alignItems: "center",
    paddingVertical: 10,
    gap: 4,
  },
  emojiChipOn: { borderColor: color.ink, backgroundColor: color.ink },
  emoji: { fontSize: 24 },
  emojiLabel: { fontFamily: type.body, fontSize: 12, color: color.ink },
  chip: {
    borderWidth: 1.5,
    borderColor: color.ink,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: color.ink },
  chipLabel: { fontFamily: type.monoBold, color: color.ink, fontSize: 13 },
  onText: { color: color.paper },
  error: { fontFamily: type.body, color: color.flare, fontSize: 15 },
});
