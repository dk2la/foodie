import type { Recipe } from "@foodie/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeHeader } from "@/components/recipe-card/header";
import { RecipeIngredients } from "@/components/recipe-card/ingredients";
import { RecipeNutrition } from "@/components/recipe-card/nutrition";
import { nutritionOf } from "@/lib/recipe-card";
import { useRecipe } from "@/lib/recipes";

/** The recipe card. Its sections live in components/recipe-card/. */
export default function RecipeScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: recipe.data?.title ?? "" }} />
      {recipe.isPending ? (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      ) : recipe.isError ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("recipes.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipe.refetch()} />
        </View>
      ) : (
        <RecipeCard recipe={recipe.data} />
      )}
    </>
  );
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  // Servings shown on the card; starts at the Recipe's own and is not saved.
  const [servings, setServings] = useState(recipe.servings);
  const nutrition = useMemo(() => nutritionOf(recipe), [recipe]);

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-8 p-4 pb-16"
    >
      <RecipeHeader recipe={recipe} />
      <RecipeIngredients
        recipe={recipe}
        servings={servings}
        onServingsChange={setServings}
        excluded={nutrition.excluded}
      />
      <RecipeNutrition
        recipe={recipe}
        perServing={nutrition.perServing}
        excluded={nutrition.excluded}
      />
      {/* Steps, Step Timers and Source (#19) go here. */}
      <StepsAndSource recipe={recipe} />
    </ScrollView>
  );
}

/** The basic Steps and Source view from #17, kept until #19 replaces it. */
function StepsAndSource({ recipe }: { recipe: Recipe }) {
  const { t } = useTranslation();
  const ingredientNames = new Map(
    recipe.ingredientGroups.flatMap((g) => g.ingredients).map((i) => [i.id, i.name]),
  );
  return (
    <>
      <View className="gap-3">
        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.steps")}
        </Text>
        {recipe.steps.map((step, index) => (
          <View key={step.id} className="gap-1">
            <Text className="text-sm font-medium text-neutral-500">
              {t("recipeForm.step", { number: index + 1 })}
              {step.timerSeconds
                ? ` · ⏱ ${t("recipes.minutes", { count: Math.round(step.timerSeconds / 60) })}`
                : ""}
            </Text>
            <Text className="text-base text-black dark:text-white">{step.text}</Text>
            {step.ingredientIds.length ? (
              <Text className="text-sm text-neutral-500">
                {step.ingredientIds
                  .map((id) => ingredientNames.get(id))
                  .filter(Boolean)
                  .join(", ")}
              </Text>
            ) : null}
          </View>
        ))}
      </View>

      {recipe.source ? (
        <View className="gap-1">
          <Text className="text-xl font-semibold text-black dark:text-white">
            {t("recipes.source")}
          </Text>
          {recipe.source.author ? (
            <Text className="text-base text-black dark:text-white">{recipe.source.author}</Text>
          ) : null}
          {recipe.source.url ? (
            <Text className="text-base text-neutral-600 dark:text-neutral-400">
              {recipe.source.url}
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
}
