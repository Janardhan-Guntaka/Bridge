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

export default function SignUpScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    setError(null);
    setNotice(null);
    setBusy(true);
    const { data, error: authError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    if (!data.session) {
      setNotice("Check your email to confirm the account, then sign in.");
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Create an account</Text>
          <Text style={styles.lede}>
            Email signup is live. Google and phone login are not wired yet.
          </Text>
          <View style={styles.form}>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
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
            {notice ? (
              <Text style={styles.notice} accessibilityLiveRegion="polite">
                {notice}
              </Text>
            ) : null}
            <Button
              label={busy ? "Creating…" : "Create account"}
              onPress={() => void onSubmit()}
              disabled={busy || !email || password.length < 6}
            />
            <SocialAuth busy={busy} />
          </View>
          <Link href="/(auth)/sign-in" style={styles.link}>
            Already have an account? Sign in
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
  title: {
    fontFamily: type.display,
    fontSize: 36,
    color: color.ink,
  },
  lede: {
    fontFamily: type.body,
    fontSize: 17,
    lineHeight: 24,
    color: color.inkMuted,
  },
  form: { gap: space.md },
  error: { fontFamily: type.body, color: color.flare, fontSize: 15 },
  notice: { fontFamily: type.body, color: color.radio, fontSize: 15 },
  link: {
    fontFamily: type.bodyBold,
    color: color.ink,
    fontSize: 16,
    textAlign: "center",
    marginTop: space.md,
  },
});
