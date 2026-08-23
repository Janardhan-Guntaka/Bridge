import { Stack } from "expo-router";
import { color, type } from "@/lib/theme";

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: color.mist },
        headerShadowVisible: false,
        headerTintColor: color.ink,
        headerTitleStyle: { fontFamily: type.bodyBold },
        contentStyle: { backgroundColor: color.mist },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="ping/[id]/index" options={{ title: "Ping" }} />
      <Stack.Screen name="ping/[id]/queue" options={{ title: "Joiner queue" }} />
      <Stack.Screen name="chat/[id]" options={{ title: "Chat" }} />
      <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
    </Stack>
  );
}
