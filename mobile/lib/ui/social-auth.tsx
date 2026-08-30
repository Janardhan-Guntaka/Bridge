import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AUTH_METHODS, signInWithProvider, type OAuthProvider } from "../auth";
import { color, space, type } from "../theme";

type Props = {
  /** Disables the buttons while the parent screen is mid-request. */
  busy?: boolean;
  onBusyChange?: (busy: boolean) => void;
};

const PROVIDERS: { id: OAuthProvider; label: string; mark: string }[] = [
  { id: "google", label: "Continue with Google", mark: "G" },
  { id: "apple", label: "Continue with Apple", mark: "" },
];

export function SocialAuth({ busy, onBusyChange }: Props) {
  const [pending, setPending] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const providers = PROVIDERS.filter((p) => AUTH_METHODS[p.id]);

  if (providers.length === 0) return null;

  async function onProvider(provider: OAuthProvider) {
    setError(null);
    setPending(provider);
    onBusyChange?.(true);

    const result = await signInWithProvider(provider);

    setPending(null);
    onBusyChange?.(false);

    // Backing out of the browser sheet is a normal thing to do, not an error.
    if (!result.ok && !result.cancelled) setError(result.message);
    // On success the auth listener in SessionProvider swaps the navigator over.
  }

  const disabled = busy || pending !== null;

  return (
    <View style={styles.wrap}>
      <View style={styles.dividerRow}>
        <View style={styles.rule} />
        <Text style={styles.dividerLabel}>or</Text>
        <View style={styles.rule} />
      </View>

      {providers.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => void onProvider(p.id)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={p.label}
          accessibilityState={{ disabled, busy: pending === p.id }}
          style={({ pressed }) => [
            styles.provider,
            disabled && styles.disabled,
            pressed && !disabled && styles.pressed,
          ]}
        >
          <Text style={styles.mark}>{p.mark}</Text>
          <Text style={styles.providerLabel}>
            {pending === p.id ? "Opening…" : p.label}
          </Text>
        </Pressable>
      ))}


      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm, marginTop: space.md },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginBottom: space.xs,
  },
  rule: { flex: 1, height: 1, backgroundColor: color.line },
  dividerLabel: {
    fontFamily: type.mono,
    fontSize: 12,
    color: color.inkMuted,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  provider: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 52,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: color.ink,
    paddingHorizontal: 20,
    backgroundColor: "transparent",
  },
  mark: {
    fontFamily: type.monoBold,
    fontSize: 16,
    color: color.ink,
    width: 18,
    textAlign: "center",
  },
  providerLabel: { fontFamily: type.bodyBold, fontSize: 16, color: color.ink },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.85 },
  error: { fontFamily: type.body, fontSize: 14, color: color.flare },
});
