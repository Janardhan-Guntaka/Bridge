import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { INTERESTS, color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { TextField } from "@/lib/ui/text-field";

export default function OnboardingScreen() {
  const { session, refreshProfile } = useSession();
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function toggle(interest: string) {
    setSelected((prev) =>
      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]
    );
  }

  async function save() {
    if (!session?.user.id) return;
    setBusy(true);
    setError(null);
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        display_name: name.trim(),
        interests: selected,
      })
      .eq("id", session.user.id);
    setBusy(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    await refreshProfile();
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>What should people call you?</Text>
        <Text style={styles.lede}>
          Interests help nearby Pings rise in your feed. Your trust score stays hidden.
        </Text>
        <TextField
          label="Display name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          placeholder="First name is enough"
        />
        <Text style={styles.section}>Interests</Text>
        <View style={styles.chips}>
          {INTERESTS.map((interest) => {
            const on = selected.includes(interest);
            return (
              <Pressable
                key={interest}
                onPress={() => toggle(interest)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={interest}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>
                  {interest}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button
          label={busy ? "Saving…" : "Enter the feed"}
          onPress={() => void save()}
          disabled={busy || name.trim().length < 2}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.mist },
  content: { padding: space.lg, gap: space.md },
  title: { fontFamily: type.display, fontSize: 34, color: color.ink },
  lede: { fontFamily: type.body, fontSize: 17, lineHeight: 24, color: color.inkMuted },
  section: { fontFamily: type.bodyBold, fontSize: 16, color: color.ink, marginTop: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1.5,
    borderColor: color.ink,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: color.ink },
  chipLabel: { fontFamily: type.bodyBold, color: color.ink, textTransform: "capitalize" },
  chipLabelOn: { color: color.paper },
  error: { fontFamily: type.body, color: color.flare },
});
