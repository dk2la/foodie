import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";

type IconName = ComponentProps<typeof Ionicons>["name"];

const tabIcon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    // The tab bar passes its theme tint colors, which are strings.
    <Ionicons name={name} color={color as string} size={size} />
  );

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: "Catalog", tabBarIcon: tabIcon("book") }} />
      <Tabs.Screen
        name="recipes"
        options={{ title: "Recipes", tabBarIcon: tabIcon("restaurant") }}
      />
      <Tabs.Screen name="plan" options={{ title: "Plan", tabBarIcon: tabIcon("calendar") }} />
      <Tabs.Screen name="shopping" options={{ title: "Shopping", tabBarIcon: tabIcon("cart") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: tabIcon("person") }} />
    </Tabs>
  );
}
