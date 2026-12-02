import Ionicons from "@expo/vector-icons/Ionicons";
import { type MealSlot, type PlannedMeal, RECIPE_LIMITS, weekStart } from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Chips, Label } from "@/components/form-fields";
import { WeekStrip } from "@/components/week-strip";
import {
  mealSlotName,
  useChangePlannedMeal,
  useMealPlanWeek,
  useRemovePlannedMeal,
} from "@/lib/meal-plan";

/** A Planned Meal from the Plan tab: `id` and the `date` it is on (to find its cached week). */
type Params = { id: string; date: string };

/** Edits a Planned Meal: its Servings, its date and Meal Slot; or removes it. Works offline. */
export default function PlannedMealScreen() {
  const { t } = useTranslation();
  const { id, date } = useLocalSearchParams<Params>();
  const week = useMealPlanWeek(weekStart(date));
  const meal = week.data?.plannedMeals.find((m) => m.id === id);

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, presentation: "modal", title: t("plan.editTitle") }}
      />
      {meal && week.data ? <EditPlannedMeal meal={meal} slots={week.data.mealSlots} /> : null}
    </>
  );
}

function EditPlannedMeal({ meal, slots }: { meal: PlannedMeal; slots: MealSlot[] }) {
  const { t } = useTranslation();
  const router = useRouter();
  const change = useChangePlannedMeal();
  const remove = useRemovePlannedMeal();
  const [servings, setServings] = useState(meal.servings);
  const [date, setDate] = useState(meal.date);
  const [mealSlotId, setMealSlotId] = useState(meal.mealSlotId);
  const changed =
    servings !== meal.servings || date !== meal.date || mealSlotId !== meal.mealSlotId;

  const save = () => {
    change(meal, {
      ...(servings !== meal.servings ? { servings } : {}),
      ...(date !== meal.date ? { date } : {}),
      ...(mealSlotId !== meal.mealSlotId ? { mealSlotId } : {}),
    });
    router.back();
  };

  const confirmRemove = () =>
    Alert.alert(t("plan.removeTitle"), meal.recipe.title, [
      { text: t("profile.cancel"), style: "cancel" },
      {
        text: t("plan.remove"),
        style: "destructive",
        onPress: () => {
          remove(meal.id);
          router.back();
        },
      },
    ]);

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-6 p-4 pb-10"
    >
      <View className="gap-2">
        <Text className="text-xl font-semibold text-black dark:text-white">
          {meal.recipe.title}
        </Text>
        <Button
          variant="secondary"
          title={t("plan.openRecipe")}
          onPress={() =>
            router.push({
              pathname: meal.recipe.isCatalog ? "/catalog/[id]" : "/recipes/[id]",
              params: { id: meal.recipe.id },
            })
          }
        />
      </View>

      <View className="gap-2">
        <Label>{t("plan.servings")}</Label>
        <View className="flex-row items-center gap-6">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("plan.fewerServings")}
            disabled={servings <= 1}
            hitSlop={8}
            onPress={() => setServings((s) => Math.max(1, s - 1))}
          >
            <Ionicons name="remove-circle-outline" size={32} color="#737373" />
          </Pressable>
          <Text className="min-w-8 text-center text-2xl font-medium text-black dark:text-white">
            {servings}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("plan.moreServings")}
            disabled={servings >= RECIPE_LIMITS.servings}
            hitSlop={8}
            onPress={() => setServings((s) => Math.min(RECIPE_LIMITS.servings, s + 1))}
          >
            <Ionicons name="add-circle-outline" size={32} color="#737373" />
          </Pressable>
        </View>
      </View>

      <View className="gap-2">
        <Label>{t("plan.date")}</Label>
        <WeekStrip selected={date} onSelect={setDate} />
      </View>

      <View className="gap-2">
        <Label>{t("plan.mealSlot")}</Label>
        <Chips
          options={[...slots]
            .sort((a, b) => a.position - b.position)
            .map((slot) => ({ value: slot.id, label: mealSlotName(slot, t) }))}
          selected={mealSlotId}
          onSelect={setMealSlotId}
        />
      </View>

      <View className="gap-3">
        <Button title={t("plan.save")} disabled={!changed} onPress={save} />
        <Button variant="destructive" title={t("plan.remove")} onPress={confirmRemove} />
      </View>
    </ScrollView>
  );
}
