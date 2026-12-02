import type { PlannedMeal, RecipeSummary } from "@foodie/shared";
import { toIsoDate, weekStart } from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { WeekStrip } from "@/components/week-strip";
import { useCatalog } from "@/lib/catalog";
import { mealSlotName, useAddPlannedMeal, useMealPlanWeek } from "@/lib/meal-plan";
import { useRecipes } from "@/lib/recipes";

/** From the Plan tab: `date` and `mealSlotId`. From a recipe card: the Recipe (see addToPlanHref). */
type Params = {
  date?: string;
  mealSlotId?: string;
  recipeId?: string;
  title?: string;
  servings?: string;
  totalMinutes?: string;
  isCatalog?: string;
};

/**
 * Adds a Planned Meal. From the Plan tab (date and Meal Slot given) the user picks a Personal or
 * Catalog Recipe; from a recipe card (Recipe given) the user picks a date and a Meal Slot.
 */
export default function AddPlannedMealScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, presentation: "modal", title: t("plan.addTitle") }}
      />
      {params.recipeId ? (
        <PickDateAndSlot
          recipe={{
            id: params.recipeId,
            title: params.title ?? "",
            servings: Number(params.servings) || 1,
            totalMinutes: params.totalMinutes ? Number(params.totalMinutes) : null,
            isCatalog: params.isCatalog === "1",
          }}
        />
      ) : params.date && params.mealSlotId ? (
        <PickRecipe date={params.date} mealSlotId={params.mealSlotId} />
      ) : null}
    </>
  );
}

function PickRecipe({ date, mealSlotId }: { date: string; mealSlotId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const add = useAddPlannedMeal();
  const [source, setSource] = useState<"personal" | "catalog">("personal");
  const personal = useRecipes();
  const catalog = useCatalog();
  const isCatalog = source === "catalog";
  const query = isCatalog ? catalog : personal;
  const recipes: RecipeSummary[] = isCatalog
    ? (catalog.data?.pages.flatMap((p) => p.recipes) ?? [])
    : (personal.data ?? []);

  return (
    <View className="flex-1 bg-white dark:bg-black">
      <View className="flex-row gap-2 p-4 pb-2">
        {(["personal", "catalog"] as const).map((s) => (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityState={{ selected: s === source }}
            onPress={() => setSource(s)}
            className={`rounded-full px-4 py-2 ${
              s === source
                ? "bg-black dark:bg-white"
                : "border border-neutral-300 dark:border-neutral-700"
            }`}
          >
            <Text
              className={`text-sm font-medium ${
                s === source ? "text-white dark:text-black" : "text-black dark:text-white"
              }`}
            >
              {s === "personal" ? t("tabs.recipes") : t("tabs.catalog")}
            </Text>
          </Pressable>
        ))}
      </View>
      {query.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : query.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">{t("recipes.loadFailed")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => query.refetch()} />
        </View>
      ) : (
        <FlatList
          data={recipes}
          keyExtractor={(r) => r.id}
          contentContainerClassName="gap-2 p-4 pb-8"
          onEndReached={() => {
            if (isCatalog && catalog.hasNextPage && !catalog.isFetchingNextPage) {
              void catalog.fetchNextPage();
            }
          }}
          ListEmptyComponent={
            <Text className="mt-8 text-center text-base text-neutral-500">
              {isCatalog ? t("plan.noCatalogRecipes") : t("plan.noRecipes")}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                add(date, mealSlotId, {
                  id: item.id,
                  title: item.title,
                  servings: item.servings,
                  totalMinutes: item.totalMinutes,
                  isCatalog,
                });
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
      )}
    </View>
  );
}

function PickDateAndSlot({ recipe }: { recipe: PlannedMeal["recipe"] }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [date, setDate] = useState(toIsoDate);
  const week = useMealPlanWeek(weekStart(date));
  const add = useAddPlannedMeal();
  const slots = [...(week.data?.mealSlots ?? [])].sort((a, b) => a.position - b.position);

  return (
    <View className="flex-1 gap-6 bg-white p-4 dark:bg-black">
      <Text className="text-xl font-semibold text-black dark:text-white">{recipe.title}</Text>
      <WeekStrip selected={date} onSelect={setDate} />
      {week.isPending ? (
        <ActivityIndicator />
      ) : week.isError ? (
        <View className="items-center gap-3">
          <Text className="text-base text-black dark:text-white">{t("plan.loadFailed")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => week.refetch()} />
        </View>
      ) : (
        <View className="gap-2">
          {slots.map((slot) => (
            <Button
              key={slot.id}
              variant="secondary"
              title={mealSlotName(slot, t)}
              onPress={() => {
                add(date, slot.id, recipe);
                router.back();
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}
