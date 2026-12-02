import type { Nutrition, NutritionExclusionReason, Recipe } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { ingredientName } from "@/lib/recipe-card";

/**
 * Nutrition per serving from the shared calculation. It does not change with the Servings
 * control. Ingredients it could not count are named, so the numbers are never silently low.
 */
export function RecipeNutrition({
  recipe,
  perServing,
  excluded,
}: {
  recipe: Recipe;
  perServing: Nutrition;
  excluded: Map<string, NutritionExclusionReason>;
}) {
  const { t } = useTranslation();
  const excludedNames = recipe.ingredientGroups
    .flatMap((g) => g.ingredients)
    .filter((i) => excluded.has(i.id))
    .map(ingredientName);
  const grams = (value: number) => t("recipeCard.grams", { value: Math.round(value) });

  return (
    <View className="gap-3">
      <Text className="text-xl font-semibold text-black dark:text-white">
        {t("recipeCard.nutrition")}
      </Text>
      <View className="flex-row gap-2">
        <Fact
          label={t("recipeCard.calories")}
          value={t("recipeCard.kcal", { value: Math.round(perServing.calories) })}
        />
        <Fact label={t("recipeCard.protein")} value={grams(perServing.protein)} />
        <Fact label={t("recipeCard.fat")} value={grams(perServing.fat)} />
        <Fact label={t("recipeCard.carbs")} value={grams(perServing.carbs)} />
      </View>
      {excludedNames.length ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("recipeCard.notCounted", { names: excludedNames.join(", ") })}`}
        </Text>
      ) : null}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 items-center gap-1 rounded-xl bg-neutral-100 px-2 py-3 dark:bg-neutral-900">
      <Text className="text-base font-semibold text-black dark:text-white">{value}</Text>
      <Text className="text-xs text-neutral-500" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
