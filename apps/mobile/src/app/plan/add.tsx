import type { PlannedMeal } from "@foodie/shared";
import { toIsoDate, weekStart } from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { WeekStrip } from "@/components/week-strip";
import { mealSlotName, useAddPlannedMeal, useMealPlanWeek } from "@/lib/meal-plan";
import { useRecipe, useRecipes } from "@/lib/recipes";

type Params = { date?: string; mealSlotId?: string; recipeId?: string };

/**
 * Adds a Planned Meal. From the Plan tab (date and Meal Slot given) the user picks a Recipe;
 * from the recipe card (Recipe given) the user picks a date and a Meal Slot.
 */
export default function AddPlannedMealScreen() {
  const { t } = useTranslation();
  const { date, mealSlotId, recipeId } = useLocalSearchParams<Params>();

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, presentation: "modal", title: t("plan.addTitle") }}
      />
      {recipeId ? (
        <PickDateAndSlot recipeId={recipeId} />
      ) : date && mealSlotId ? (
        <PickRecipe date={date} mealSlotId={mealSlotId} />
      ) : null}
    </>
  );
}

function PickRecipe({ date, mealSlotId }: { date: string; mealSlotId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const recipes = useRecipes();
  const add = useAddPlannedMeal();

  if (recipes.isPending) return <ActivityIndicator className="mt-8" />;
  if (recipes.isError) {
    return (
      <View className="flex-1 items-center gap-3 bg-white p-6 dark:bg-black">
        <Text className="text-base text-black dark:text-white">{t("recipes.loadFailed")}</Text>
        <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipes.refetch()} />
      </View>
    );
  }
  return (
    <FlatList
      className="flex-1 bg-white dark:bg-black"
      data={recipes.data}
      keyExtractor={(r) => r.id}
      contentContainerClassName="gap-2 p-4 pb-8"
      ListEmptyComponent={
        <Text className="mt-8 text-center text-base text-neutral-500">{t("plan.noRecipes")}</Text>
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            add(date, mealSlotId, recipeOf(item));
            router.back();
          }}
          className="gap-1 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800"
        >
          <Text className="text-lg font-medium text-black dark:text-white">{item.title}</Text>
          <Text className="text-sm text-neutral-500">
            {t("recipes.servings", { count: item.servings })}
          </Text>
        </Pressable>
      )}
    />
  );
}

function PickDateAndSlot({ recipeId }: { recipeId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const recipe = useRecipe(recipeId);
  const [date, setDate] = useState(toIsoDate);
  const week = useMealPlanWeek(weekStart(date));
  const add = useAddPlannedMeal();
  const slots = [...(week.data?.mealSlots ?? [])].sort((a, b) => a.position - b.position);

  return (
    <View className="flex-1 gap-6 bg-white p-4 dark:bg-black">
      <Text className="text-xl font-semibold text-black dark:text-white">
        {recipe.data?.title ?? ""}
      </Text>
      <WeekStrip selected={date} onSelect={setDate} />
      {week.isPending || recipe.isPending ? (
        <ActivityIndicator />
      ) : week.isError || recipe.isError ? (
        <Text className="text-base text-black dark:text-white">{t("plan.loadFailed")}</Text>
      ) : (
        <View className="gap-2">
          {slots.map((slot) => (
            <Button
              key={slot.id}
              variant="secondary"
              title={mealSlotName(slot, t)}
              onPress={() => {
                add(date, slot.id, recipeOf(recipe.data));
                router.back();
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function recipeOf(recipe: {
  id: string;
  title: string;
  servings: number;
  totalMinutes: number | null;
}): PlannedMeal["recipe"] {
  return {
    id: recipe.id,
    title: recipe.title,
    servings: recipe.servings,
    totalMinutes: recipe.totalMinutes,
  };
}
