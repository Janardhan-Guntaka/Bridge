import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { formatTtl } from "@/lib/format";
import { useMyPings } from "@/lib/use-my-pings";
import { useSession } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";

export default function YouScreen() {
  const { profile, session, signOut } = useSession();
  const { state } = useMyPings(session?.user.id);
  const router = useRouter();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.name}>{profile?.display_name ?? "You"}</Text>
      <Text style={styles.meta}>{session?.user.email}</Text>
      {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}

      <View style={styles.tags}>
        {(profile?.interests ?? []).map((interest) => (
          <View key={interest} style={styles.tag}>
            <Text style={styles.tagLabel}>{interest}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.section}>Your live Pings</Text>
      {state.status === "ready" ? (
        state.events.map((event) => (
          <Pressable
            key={event.id}
            onPress={() => router.push(`/(app)/ping/${event.id}`)}
            accessibilityRole="button"
            accessibilityLabel={`${event.activity_emoji} ${event.title}`}
            style={styles.pingRow}
          >
            <Text style={styles.emoji}>{event.activity_emoji}</Text>
            <Text style={styles.pingTitle} numberOfLines={1}>
              {event.title}
            </Text>
            <Text style={styles.ttl}>{formatTtl(event.expires_at)}</Text>
          </Pressable>
        ))
      ) : (
        <Text style={styles.note}>
          {state.status === "error"
            ? state.message
            : "Pings you host will show up here until they expire."}
        </Text>
      )}

      <Text style={styles.note}>
        Trust score stays off this screen. Hosts only see a warning in their Joiner queue.
      </Text>

      <Pressable
        onPress={() => router.push("/(app)/notifications")}
        accessibilityRole="button"
        accessibilityLabel="Notifications"
        style={styles.linkRow}
      >
        <Text style={styles.link}>Notifications</Text>
      </Pressable>

      <Button label="Sign out" onPress={() => void signOut()} variant="ghost" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md },
  name: { fontFamily: type.display, fontSize: 36, color: color.ink },
  meta: { fontFamily: type.body, color: color.inkMuted, fontSize: 16 },
  bio: { fontFamily: type.body, fontSize: 17, color: color.ink, lineHeight: 24 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: {
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: color.surface,
  },
  tagLabel: { fontFamily: type.body, color: color.ink, textTransform: "capitalize" },
  section: {
    fontFamily: type.monoBold,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: color.radio,
    marginTop: 8,
  },
  pingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: color.surface,
    borderRadius: 14,
    padding: space.md,
    borderWidth: 1,
    borderColor: color.line,
  },
  emoji: { fontSize: 24 },
  pingTitle: { flex: 1, fontFamily: type.bodyBold, fontSize: 16, color: color.ink },
  ttl: { fontFamily: type.mono, fontSize: 12, color: color.inkMuted },
  note: { fontFamily: type.body, fontSize: 14, color: color.inkMuted, lineHeight: 20 },
  linkRow: { paddingVertical: 8 },
  link: { fontFamily: type.bodyBold, fontSize: 17, color: color.radio },
});
