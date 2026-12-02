import type { Recipe } from "@foodie/shared";
import { useKeepAwake } from "expo-keep-awake";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { RunningTimers, StepTimer } from "@/components/recipe/step-timer";
import { servingsFromParam } from "@/lib/cooking-mode";
import { track } from "@/lib/observability";
import { formatAmount, ingredientName } from "@/lib/recipe-card";
import { linkedIngredients } from "@/lib/recipe-steps";
import { useRecipe } from "@/lib/recipes";

/**
 * Cooking Mode: one Step per screen in large type, its Ingredients scaled to the Servings chosen
 * on the card. The screen stays on. Works offline from the Recipe cached when the card was opened.
 */
export default function CookingModeScreen() {
  useKeepAwake();
  const { t } = useTranslation();
  const { id, servings } = useLocalSearchParams<{ id: string; servings?: string }>();
  const recipe = useRecipe(id);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: recipe.data?.title ?? "" }} />
      {recipe.data ? (
        <CookingSteps
          recipe={recipe.data}
          servings={servingsFromParam(servings, recipe.data.servings)}
        />
      ) : recipe.isError ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("recipes.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipe.refetch()} />
        </View>
      ) : (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      )}
    </>
  );
}

function CookingSteps({ recipe, servings }: { recipe: Recipe; servings: number }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [index, setIndex] = useState(0);
  useEffect(() => track("cooking_mode_started", {}), []);
  const total = recipe.steps.length;
  const step = recipe.steps[Math.min(index, total - 1)];
  if (!step) return null;
  const isLast = index >= total - 1;
  const ingredients = linkedIngredients(recipe, step.ingredientIds, servings);

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-white dark:bg-black">
      <View className="gap-2 px-5 pt-4">
        <Text className="text-base font-medium text-neutral-500">
          {t("cookingMode.progress", { current: index + 1, total })} ·{" "}
          {t("recipes.servings", { count: servings })}
        </Text>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: total, now: index + 1 }}
          className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
        >
          <View
            className="h-full rounded-full bg-black dark:bg-white"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="gap-8 p-5 pb-10">
        <Text className="text-3xl leading-snug text-black dark:text-white">{step.text}</Text>

        {ingredients.length ? (
          <View className="gap-3">
            <Text className="text-base font-medium text-neutral-500">
              {t("cookingMode.ingredients")}
            </Text>
            {ingredients.map((i) => (
              <View key={i.id} className="flex-row items-baseline gap-3">
                <Text className="text-2xl font-semibold text-black dark:text-white">
                  {i.quantity
                    ? `${formatAmount(i.quantity.amount, i18n.language)} ${t(`units.${i.quantity.unit}`)}`
                    : "·"}
                </Text>
                <Text className="flex-1 text-2xl text-black dark:text-white">
                  {ingredientName(i)}
                  {i.note ? <Text className="text-neutral-500">, {i.note}</Text> : null}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {step.timerSeconds ? (
          <StepTimer
            large
            stepId={step.id}
            seconds={step.timerSeconds}
            label={{ recipeId: recipe.id, recipeTitle: recipe.title, stepNumber: index + 1 }}
          />
        ) : null}

        <RunningTimers
          recipeId={recipe.id}
          exceptStepId={step.id}
          onOpen={(stepId) => {
            const at = recipe.steps.findIndex((s) => s.id === stepId);
            if (at >= 0) setIndex(at);
          }}
        />
      </ScrollView>

      <View className="flex-row gap-3 px-5 pb-4">
        <View className="flex-1">
          <Button
            variant="secondary"
            title={t("cookingMode.back")}
            disabled={index === 0}
            onPress={() => setIndex(index - 1)}
          />
        </View>
        <View className="flex-1">
          <Button
            title={isLast ? t("cookingMode.finish") : t("cookingMode.next")}
            onPress={() => (isLast ? router.back() : setIndex(index + 1))}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}
