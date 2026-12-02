import { type PlannedMeal, plannedDayNutrition } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { ingredientName } from "@/lib/recipe-card";

/**
 * A day's Daily Nutrition, computed on the device from the cached Meal Plan, so it follows every
 * change at once, also offline. What it could not count is named, so a low total is never silent.
 */
export function DailyNutrition({ meals }: { meals: readonly PlannedMeal[] }) {
  const { t } = useTranslation();
  const { total, excluded, notLoaded } = plannedDayNutrition(meals);
  const grams = (value: number) => t("recipeCard.grams", { value: Math.round(value) });
  const excludedNames = excluded.map(({ recipe, ingredient }) =>
    t("dailyNutrition.inRecipe", { name: ingredientName(ingredient), recipe: recipe.title }),
  );
  const notLoadedTitles = [...new Set(notLoaded.map((m) => m.recipe.title))];

  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase text-neutral-500">
        {t("dailyNutrition.title")}
        {excludedNames.length || notLoadedTitles.length ? " *" : ""}
      </Text>
      <View className="flex-row gap-2">
        <Fact
          label={t("recipeCard.calories")}
          value={t("recipeCard.kcal", { value: Math.round(total.calories) })}
        />
        <Fact label={t("recipeCard.protein")} value={grams(total.protein)} />
        <Fact label={t("recipeCard.fat")} value={grams(total.fat)} />
        <Fact label={t("recipeCard.carbs")} value={grams(total.carbs)} />
      </View>
      {excludedNames.length ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("dailyNutrition.notCounted", { names: excludedNames.join(", ") })}`}
        </Text>
      ) : null}
      {notLoadedTitles.length ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("dailyNutrition.notLoaded", { titles: notLoadedTitles.join(", ") })}`}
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
