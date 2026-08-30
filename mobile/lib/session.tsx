import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { ProfileRow } from "./types";

type SessionValue = {
  ready: boolean;
  session: Session | null;
  profile: ProfileRow | null;
  accessToken: string | null;
  /** Every account must verify a phone number before entering the app. */
  phoneVerified: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

async function loadProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.warn("profile load failed", error.message);
    return null;
  }
  return data;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const refreshProfile = useCallback(async () => {
    const userId = session?.user.id;
    if (!userId) {
      setProfile(null);
      return;
    }
    setProfile(await loadProfile(userId));
  }, [session?.user.id]);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user.id) {
        setProfile(await loadProfile(data.session.user.id));
      }
      setReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, next) => {
        setSession(next);
        if (next?.user.id) {
          setProfile(await loadProfile(next.user.id));
        } else {
          setProfile(null);
        }
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      session,
      profile,
      accessToken: session?.access_token ?? null,
      phoneVerified: Boolean(session?.user?.phone_confirmed_at),
      refreshProfile,
      signOut: async () => {
        await supabase.auth.signOut();
      },
    }),
    [ready, session, profile, refreshProfile]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return ctx;
}
