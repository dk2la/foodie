import type { Recipe } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, Text, View } from "react-native";
import { sourceHost } from "@/lib/recipe-steps";

/** The Recipe's Source: its author and a link that opens the original in the browser. */
export function RecipeSource({ source }: { source: Recipe["source"] }) {
  const { t } = useTranslation();
  if (!source || (!source.url && !source.author)) return null;
  const { url, author } = source;

  return (
    <View className="gap-1">
      <Text className="text-xl font-semibold text-black dark:text-white">
        {t("recipes.source")}
      </Text>
      {author ? (
        <Text className="text-base text-black dark:text-white">
          {t("recipeCard.sourceBy", { author })}
        </Text>
      ) : null}
      {url ? (
        <Pressable
          accessibilityRole="link"
          accessibilityHint={t("recipeCard.openSource")}
          onPress={() => {
            // Nothing to do if no app can open it; the url was validated as http(s) on save.
            Linking.openURL(url).catch(() => {});
          }}
          className="self-start py-1"
        >
          <Text className="text-base text-blue-600 underline dark:text-blue-400">
            {sourceHost(url)}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
