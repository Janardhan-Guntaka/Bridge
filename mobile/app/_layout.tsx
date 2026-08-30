import "react-native-gesture-handler";
import { AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold } from "@expo-google-fonts/atkinson-hyperlegible";
import { Fraunces_700Bold } from "@expo-google-fonts/fraunces";
import { IBMPlexMono_500Medium, IBMPlexMono_700Bold } from "@expo-google-fonts/ibm-plex-mono";
import { useFonts } from "expo-font";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { View } from "react-native";
import { SessionProvider, useSession } from "@/lib/session";
import { supabaseConfigured } from "@/lib/supabase";
import { color } from "@/lib/theme";
import { ScreenState } from "@/lib/ui/screen-state";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * handle_new_user seeds display_name as 'New user', which is truthy -- so a
 * plain falsy check let everyone skip onboarding and land in the app unnamed
 * and with no interests (which is why interest scoring never had data).
 */
const PLACEHOLDER_NAME = "New user";

function needsOnboarding(displayName: string | null | undefined): boolean {
  const name = displayName?.trim();
  return !name || name === PLACEHOLDER_NAME;
}

function Gate() {
  const { ready, session, profile, phoneVerified } = useSession();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;

    const root = segments[0];
    const inAuth = root === "(auth)";
    const inOnboarding = root === "onboarding";
    const inVerifyPhone = root === "verify-phone";
    // The OAuth deep link lands on /auth/callback; treat it like the auth group
    // so the Gate moves the user onward once the session is in place.
    const inOAuthCallback = root === "auth";

    if (!session) {
      if (!inAuth) router.replace("/(auth)/sign-in");
      return;
    }

    // Mandatory for every account, whichever method they signed in with.
    // auth.users.phone is UNIQUE, so this is what enforces one account
    // per person -- the API refuses writes without it too.
    if (!phoneVerified) {
      if (!inVerifyPhone) router.replace("/verify-phone");
      return;
    }

    if (needsOnboarding(profile?.display_name)) {
      if (!inOnboarding) router.replace("/onboarding");
      return;
    }

    if (inAuth || inOnboarding || inVerifyPhone || inOAuthCallback) {
      router.replace("/(app)/(tabs)");
    }
  }, [ready, session, phoneVerified, profile?.display_name, segments, router]);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.mist } }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="auth/callback" />
      <Stack.Screen name="verify-phone" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="(app)" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    AtkinsonHyperlegible_400Regular,
    AtkinsonHyperlegible_700Bold,
    Fraunces_700Bold,
    IBMPlexMono_500Medium,
    IBMPlexMono_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: color.mist }} />;
  }

  if (!supabaseConfigured) {
    return (
      <View style={{ flex: 1, backgroundColor: color.mist }}>
        <ScreenState
          status="error"
          title="Missing env"
          message="Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env."
        />
      </View>
    );
  }

  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  );
}
