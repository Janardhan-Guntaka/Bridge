import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useChat } from "@/lib/use-chat";
import { useSession } from "@/lib/session";
import { color, space, type } from "@/lib/theme";
import { Button } from "@/lib/ui/button";
import { ScreenState } from "@/lib/ui/screen-state";

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const { state, send } = useChat(id);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === "loading") {
    return <ScreenState status="loading" title="Opening chat" />;
  }
  if (state.status === "error") {
    return <ScreenState status="error" message={state.message} />;
  }

  const mine = session?.user.id;

  async function onSend() {
    if (!mine) return;
    setBusy(true);
    setError(null);
    try {
      await send(mine, draft);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={88}
    >
      <FlatList
        data={state.messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={styles.empty}>Say when and where to meet before the fuse burns out.</Text>
        }
        renderItem={({ item }) => {
          const isMine = item.sender_id === mine;
          return (
            <View
              style={[styles.bubble, isMine ? styles.mine : styles.theirs]}
              accessibilityRole="text"
            >
              <Text style={[styles.body, isMine && styles.mineBody]}>{item.body}</Text>
            </View>
          );
        }}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message the group"
          placeholderTextColor={color.inkMuted}
          accessibilityLabel="Message"
          style={styles.input}
        />
        <View style={styles.send}>
          <Button
            label={busy ? "…" : "Send"}
            onPress={() => void onSend()}
            disabled={busy || !draft.trim()}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: color.mist },
  list: { padding: space.md, gap: 8, flexGrow: 1 },
  empty: {
    fontFamily: type.body,
    color: color.inkMuted,
    textAlign: "center",
    marginTop: 48,
    paddingHorizontal: space.lg,
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  mine: { alignSelf: "flex-end", backgroundColor: color.ink },
  theirs: { alignSelf: "flex-start", backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  body: { fontFamily: type.body, fontSize: 16, color: color.ink },
  mineBody: { color: color.paper },
  composer: {
    flexDirection: "row",
    gap: 8,
    padding: space.md,
    backgroundColor: color.paper,
    borderTopWidth: 1,
    borderTopColor: color.line,
    alignItems: "center",
  },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1.5,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: type.body,
    fontSize: 16,
    color: color.ink,
    backgroundColor: color.surface,
  },
  send: { width: 96 },
  error: { fontFamily: type.body, color: color.flare, paddingHorizontal: space.md },
});
