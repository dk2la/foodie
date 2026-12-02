import { onlineManager } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Text, View } from "react-native";
import { SingleChoice } from "@/components/chips";
import { Button } from "@/components/form-fields";
import { LANGUAGES, type Language } from "@/i18n/languages";
import { aiErrorMessageKey } from "@/lib/ai-errors";
import { requirePro } from "@/lib/pro";
import { useTranslateRecipe } from "@/lib/recipes";

/**
 * "Translate" (Pro): pick a language and get the Recipe translated as a new Personal Recipe.
 * Needs a connection; without Pro the paywall shows first.
 */
export function TranslateRecipe({ recipeId }: { recipeId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const translate = useTranslateRecipe(recipeId);
  const [picking, setPicking] = useState(false);
  const [offline, setOffline] = useState(false);

  async function start() {
    const isOffline = !onlineManager.isOnline();
    setOffline(isOffline);
    if (isOffline) return;
    if (await requirePro("recipe-translation")) setPicking(true);
  }

  function pick(language: Language | null) {
    if (!language) return;
    if (!onlineManager.isOnline()) {
      setOffline(true);
      return;
    }
    setOffline(false);
    translate.mutate(language, {
      onSuccess: (recipe) => {
        setPicking(false);
        router.push({ pathname: "/recipes/[id]", params: { id: recipe.id } });
      },
    });
  }

  return (
    <View className="gap-3">
      {picking ? (
        <>
          <Text className="text-base font-medium text-neutral-500">{t("recipes.translateTo")}</Text>
          {translate.isPending ? (
            <View className="flex-row items-center gap-2">
              <ActivityIndicator />
              <Text className="text-base text-black dark:text-white">
                {t("recipes.translating")}
              </Text>
            </View>
          ) : (
            <SingleChoice
              options={LANGUAGES.map(({ code, name }) => ({ value: code, label: name }))}
              value={null}
              onChange={pick}
            />
          )}
        </>
      ) : (
        <Button variant="secondary" title={t("recipes.translate")} onPress={() => void start()} />
      )}
      {offline ? (
        <Text className="text-sm text-neutral-500">{t("recipes.translateOffline")}</Text>
      ) : translate.isError ? (
        <Text className="text-sm text-red-600">
          {t(aiErrorMessageKey(translate.error, "recipes.translateFailed"))}
        </Text>
      ) : null}
    </View>
  );
}
