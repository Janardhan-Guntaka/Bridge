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
import { SafeAreaView } from "react-native-safe-area-context";
import {
  confirmPhoneVerification,
  isPlausiblePhone,
  startPhoneVerification,
  toE164,
} from "@/lib/auth";
import { useSession } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { TextField } from "@/lib/ui/text-field";

type Step = "number" | "code";

/**
 * Mandatory step between signing in and reaching the app. Every account
 * verifies one phone number, whichever method they signed in with, because
 * auth.users.phone is UNIQUE -- that is what keeps it to one account per
 * person. The Gate in app/_layout.tsx routes here until phone_confirmed_at
 * is set, and the API refuses writes without it.
 */
export default function VerifyPhoneScreen() {
  const { signOut } = useSession();
  const [step, setStep] = useState<Step>("number");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSend() {
    setError(null);
    setNotice(null);
    setBusy(true);
    const result = await startPhoneVerification(phone);
    setBusy(false);

    if (!result.ok) {
      setError("message" in result ? result.message : "Couldn't send the code.");
      return;
    }
    setStep("code");
    setNotice(`Code sent to ${toE164(phone)}.`);
  }

  async function onVerify() {
    setError(null);
    setBusy(true);
    const result = await confirmPhoneVerification(phone, code);
    setBusy(false);

    if (!result.ok) {
      setError("message" in result ? result.message : "That code didn't work.");
      return;
    }
    // Supabase emits USER_UPDATED; SessionProvider picks up phone_confirmed_at
    // and the Gate moves on to onboarding.
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.kicker}>ONE LAST STEP</Text>
          <Text style={styles.title}>
            {step === "number" ? "Verify your number" : "Enter the code"}
          </Text>
          <Text style={styles.lede}>
            {step === "number"
              ? "Bridge is people meeting in person, so every account is tied to one phone number. Yours is never shown to anyone."
              : `Sent to ${toE164(phone)}. It expires in a few minutes.`}
          </Text>

          <View style={styles.form}>
            {step === "number" ? (
              <>
                <TextField
                  label="Phone number"
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                  placeholder="+1 555 123 4567"
                />
                {error ? (
                  <Text style={styles.error} accessibilityLiveRegion="polite">
                    {error}
                  </Text>
                ) : null}
                <Button
                  label={busy ? "Sending…" : "Send code"}
                  onPress={() => void onSend()}
                  disabled={busy || !isPlausiblePhone(phone)}
                />
              </>
            ) : (
              <>
                <TextField
                  label="Six-digit code"
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  autoCapitalize="none"
                  placeholder="123456"
                />
                {notice ? <Text style={styles.notice}>{notice}</Text> : null}
                {error ? (
                  <Text style={styles.error} accessibilityLiveRegion="polite">
                    {error}
                  </Text>
                ) : null}
                <Button
                  label={busy ? "Checking…" : "Verify"}
                  onPress={() => void onVerify()}
                  disabled={busy || code.trim().length < 4}
                />
                <Pressable
                  onPress={() => void onSend()}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Send a new code"
                >
                  <Text style={styles.link}>Send a new code</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setStep("number");
                    setCode("");
                    setError(null);
                    setNotice(null);
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Use a different number"
                >
                  <Text style={styles.link}>Use a different number</Text>
                </Pressable>
              </>
            )}
          </View>

          <Pressable
            onPress={() => void signOut()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Text style={styles.linkMuted}>Sign out</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.mist },
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.sm, flexGrow: 1 },
  kicker: {
    fontFamily: type.mono,
    fontSize: 12,
    letterSpacing: 3,
    color: color.inkMuted,
  },
  title: { fontFamily: type.display, fontSize: 32, color: color.ink, lineHeight: 38 },
  lede: {
    fontFamily: type.body,
    fontSize: 15,
    color: color.inkMuted,
    lineHeight: 22,
  },
  form: { gap: space.md, marginTop: space.md },
  error: { fontFamily: type.body, fontSize: 14, color: color.flare },
  notice: { fontFamily: type.body, fontSize: 14, color: color.radio },
  link: {
    fontFamily: type.bodyBold,
    fontSize: 15,
    color: color.ink,
    marginTop: space.md,
  },
  linkMuted: {
    fontFamily: type.body,
    fontSize: 14,
    color: color.inkMuted,
    marginTop: space.xl,
  },
});
