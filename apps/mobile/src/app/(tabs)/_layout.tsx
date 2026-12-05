import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { ColorValue } from "react-native";
import { isOnboardingDone } from "@/lib/onboarding";

type IconName = ComponentProps<typeof Ionicons>["name"];

const tabIcon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    // The tab bar passes its theme tint colors, which are strings.
    <Ionicons name={name} color={color as string} size={size} />
  );

export default function TabsLayout() {
  const { t } = useTranslation();

  // First launch: onboarding, which then lands on the catalog.
  if (!isOnboardingDone()) return <Redirect href="/onboarding" />;

  return (
    <Tabs>
      <Tabs.Screen
        name="index"
        options={{ title: t("tabs.catalog"), tabBarIcon: tabIcon("book") }}
      />
      <Tabs.Screen
        name="recipes"
        options={{ title: t("tabs.recipes"), tabBarIcon: tabIcon("restaurant") }}
      />
      <Tabs.Screen
        name="plan"
        options={{ title: t("tabs.plan"), tabBarIcon: tabIcon("calendar") }}
      />
      <Tabs.Screen
        name="shopping"
        options={{ title: t("tabs.shopping"), tabBarIcon: tabIcon("cart") }}
      />
      <Tabs.Screen
        name="nutritionist"
        options={{ title: t("tabs.nutritionist"), tabBarIcon: tabIcon("chatbubbles") }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t("tabs.profile"), tabBarIcon: tabIcon("person") }}
      />
    </Tabs>
  );
}
