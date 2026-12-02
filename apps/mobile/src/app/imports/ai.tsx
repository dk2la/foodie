import { Stack, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { PlaceholderScreen } from "@/components/placeholder-screen";

/**
 * AI Import, opened from the AI Import offer with the `url` Site Import could not read.
 *
 * Seam for AI Import (#62, #63): this placeholder stands in until AI Import lands. Replace
 * this screen: start the import job for `url` (or for pasted text when opened without one),
 * show it processing, and when ready `router.replace` to `/imports/drafts/[id]`, where the
 * Import Draft is reviewed and confirmed exactly like a Site Import draft (ADR 0026).
 */
export default function AiImportScreen() {
  const { t } = useTranslation();
  const { url } = useLocalSearchParams<{ url?: string }>();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("import.ai.title") }} />
      <PlaceholderScreen title={t("import.ai.title")}>
        {url ? <Text className="text-sm text-neutral-500">{url}</Text> : null}
        <Text className="text-center text-base text-neutral-600 dark:text-neutral-400">
          {t("import.ai.soon")}
        </Text>
      </PlaceholderScreen>
    </>
  );
}
