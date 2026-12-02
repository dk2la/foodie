import Constants from "expo-constants";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, Text, View } from "react-native";
import { siteLinksFrom } from "@/lib/site-links";

const links = siteLinksFrom(Constants.expoConfig?.extra);

/** Privacy Policy, Terms of Use and Support on the website (`apps/site`). */
export function SiteLinks() {
  const { t } = useTranslation();
  const items = [
    { url: links.privacy, label: t("profile.privacyPolicy") },
    { url: links.terms, label: t("profile.terms") },
    { url: links.support, label: t("profile.support") },
  ];

  return (
    <View className="mt-6 flex-row flex-wrap justify-center gap-x-4 gap-y-2">
      {items.map(({ url, label }) => (
        <Pressable key={url} accessibilityRole="link" onPress={() => Linking.openURL(url)}>
          <Text className="text-sm text-neutral-600 underline dark:text-neutral-400">{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
