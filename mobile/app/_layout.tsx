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

function Gate() {
  const { ready, session, profile } = useSession();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;

    const root = segments[0];
    const inAuth = root === "(auth)";
    const inOnboarding = root === "onboarding";

    if (!session) {
      if (!inAuth) router.replace("/(auth)/sign-in");
      return;
    }

    if (!profile?.display_name) {
      if (!inOnboarding) router.replace("/onboarding");
      return;
    }

    if (inAuth || inOnboarding) {
      router.replace("/(app)/(tabs)");
    }
  }, [ready, session, profile?.display_name, segments, router]);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.mist } }}>
      <Stack.Screen name="(auth)" />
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
