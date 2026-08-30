import { Link } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { SocialAuth } from "@/lib/ui/social-auth";
import { TextField } from "@/lib/ui/text-field";

export default function SignInScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    setError(null);
    setBusy(true);
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (authError) setError(authError.message);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.kicker}>BRIDGE</Text>
          <Text style={styles.title}>Show up while it lasts.</Text>
          <Text style={styles.lede}>
            Live Pings vanish on a timer. Sign in to host or join one nearby.
          </Text>
          <View style={styles.form}>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="you@campus.edu"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
            />
            {error ? (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            <Button
              label={busy ? "Signing in…" : "Sign in"}
              onPress={() => void onSubmit()}
              disabled={busy || !email || !password}
            />
            <SocialAuth busy={busy} />
          </View>
          <Link href="/(auth)/sign-up" style={styles.link}>
            New here? Create an account
          </Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.mist },
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.md, paddingTop: space.xl },
  kicker: {
    fontFamily: type.monoBold,
    letterSpacing: 3,
    color: color.radio,
    fontSize: 12,
  },
  title: {
    fontFamily: type.display,
    fontSize: 40,
    lineHeight: 44,
    color: color.ink,
  },
  lede: {
    fontFamily: type.body,
    fontSize: 18,
    lineHeight: 26,
    color: color.inkMuted,
  },
  form: { gap: space.md, marginTop: space.sm },
  error: { fontFamily: type.body, color: color.flare, fontSize: 15 },
  link: {
    fontFamily: type.bodyBold,
    color: color.ink,
    fontSize: 16,
    textAlign: "center",
    marginTop: space.md,
  },
});
