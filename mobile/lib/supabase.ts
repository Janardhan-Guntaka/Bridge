import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import type { Database } from "../../types/supabase";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = Boolean(url && anonKey);

/**
 * SecureStore rejects values over ~2048 bytes on Android, and a Supabase
 * session routinely exceeds that once an OAuth provider_token is attached.
 * The old adapter only warned and then wrote anyway, so the write failed and
 * the user was silently signed out on next launch.
 *
 * Values that fit are stored as-is. Larger ones are split across `key.0`,
 * `key.1`, ... with a manifest left at `key`. Plain values written by the
 * previous adapter still read back correctly.
 */
const CHUNK_PREFIX = "__chunks__:";
const CHUNK_SIZE = 1536;

async function getChunked(key: string): Promise<string | null> {
  const head = await SecureStore.getItemAsync(key);
  if (head === null || !head.startsWith(CHUNK_PREFIX)) return head;

  const count = Number.parseInt(head.slice(CHUNK_PREFIX.length), 10);
  if (!Number.isFinite(count) || count <= 0) return null;

  const parts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const part = await SecureStore.getItemAsync(`${key}.${i}`);
    // A missing chunk means the stored session is torn; treat it as absent so
    // the user gets a clean sign-in instead of a corrupt session.
    if (part === null) return null;
    parts.push(part);
  }
  return parts.join("");
}

async function clearChunks(key: string): Promise<void> {
  const head = await SecureStore.getItemAsync(key);
  if (head === null || !head.startsWith(CHUNK_PREFIX)) return;
  const count = Number.parseInt(head.slice(CHUNK_PREFIX.length), 10);
  if (!Number.isFinite(count)) return;
  for (let i = 0; i < count; i += 1) {
    await SecureStore.deleteItemAsync(`${key}.${i}`);
  }
}

const ExpoSecureStoreAdapter = {
  getItem: (key: string) => getChunked(key),

  setItem: async (key: string, value: string) => {
    await clearChunks(key);

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      return;
    }

    const count = Math.ceil(value.length / CHUNK_SIZE);
    for (let i = 0; i < count; i += 1) {
      await SecureStore.setItemAsync(
        `${key}.${i}`,
        value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      );
    }
    await SecureStore.setItemAsync(key, `${CHUNK_PREFIX}${count}`);
  },

  removeItem: async (key: string) => {
    await clearChunks(key);
    await SecureStore.deleteItemAsync(key);
  },
};

export const supabase = createClient<Database>(
  url || "http://127.0.0.1:54321",
  anonKey || "public-anon-key",
  {
    auth: {
      storage: ExpoSecureStoreAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === "web",
      // PKCE is required for the browser-based OAuth flow: the provider hands
      // back a `code` on the deep link, which we exchange for a session.
      flowType: "pkce",
    },
  }
);
