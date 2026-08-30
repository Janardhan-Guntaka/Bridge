import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { color, space, type } from "@/lib/theme";

/**
 * Landing pad for the OAuth deep link (`.../--/auth/callback?code=...`).
 *
 * By the time this renders, signInWithProvider has already caught the redirect
 * and exchanged the code for a session, and the Gate in app/_layout.tsx is
 * about to route onward — to /verify-phone, onboarding, or the feed.
 *
 * The file exists purely so expo-router has a route to match. Without it the
 * deep link resolves to nothing and the user sees "Unmatched Route" flash on
 * top of an otherwise successful sign-in.
 */
export default function AuthCallbackScreen() {
  return (
    <View style={styles.wrap}>
      <ActivityIndicator color={color.ink} />
      <Text style={styles.label}>Signing you in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    backgroundColor: color.mist,
  },
  label: { fontFamily: type.body, fontSize: 15, color: color.inkMuted },
});
