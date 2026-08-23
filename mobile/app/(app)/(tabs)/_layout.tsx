import { Tabs } from "expo-router";
import { Text } from "react-native";
import { color, type } from "@/lib/theme";

function TabMark({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text
      style={{
        fontFamily: type.monoBold,
        fontSize: 11,
        letterSpacing: 0.8,
        color: focused ? color.flare : color.inkMuted,
      }}
    >
      {label}
    </Text>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: color.mist },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: type.display, fontSize: 22, color: color.ink },
        tabBarStyle: {
          backgroundColor: color.paper,
          borderTopColor: color.line,
          height: 64,
        },
        tabBarShowLabel: false,
        tabBarActiveTintColor: color.flare,
        tabBarInactiveTintColor: color.inkMuted,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Live Pings",
          tabBarIcon: ({ focused }) => <TabMark label="FEED" focused={focused} />,
          tabBarAccessibilityLabel: "Feed",
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: "Drop a Ping",
          tabBarIcon: ({ focused }) => <TabMark label="DROP" focused={focused} />,
          tabBarAccessibilityLabel: "Drop a Ping",
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: "Chats",
          tabBarIcon: ({ focused }) => <TabMark label="CHAT" focused={focused} />,
          tabBarAccessibilityLabel: "Chats",
        }}
      />
      <Tabs.Screen
        name="you"
        options={{
          title: "You",
          tabBarIcon: ({ focused }) => <TabMark label="YOU" focused={focused} />,
          tabBarAccessibilityLabel: "You",
        }}
      />
    </Tabs>
  );
}
