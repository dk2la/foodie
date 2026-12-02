import Ionicons from "@expo/vector-icons/Ionicons";
import { toIsoDate, weekStart } from "@foodie/shared";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { DailyNutrition } from "@/components/plan/daily-nutrition";
import { formatDate, WeekStrip } from "@/components/week-strip";
import { mealSlotName, useMealPlanWeek } from "@/lib/meal-plan";
import { dayOf } from "@/lib/meal-plan-cache";

/** The Meal Plan: a day of the Household's calendar with its Meal Slots and Planned Meals. */
export default function PlanScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [date, setDate] = useState(toIsoDate);
  const week = useMealPlanWeek(weekStart(date));

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">{t("tabs.plan")}</Text>
        <View className="flex-row items-center gap-4">
          <Link href={{ pathname: "/plan/templates", params: { date } }} asChild>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("planTemplates.title")}
              hitSlop={12}
            >
              <Ionicons name="copy-outline" size={24} color="#737373" />
            </Pressable>
          </Link>
          <Link href="/plan/slots" asChild>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("mealSlotsEdit.title")}
              hitSlop={12}
            >
              <Ionicons name="options-outline" size={24} color="#737373" />
            </Pressable>
          </Link>
          <Button
            variant="secondary"
            title={t("plan.today")}
            onPress={() => setDate(toIsoDate())}
          />
        </View>
      </View>
      <View className="px-4 pb-2">
        <WeekStrip selected={date} onSelect={setDate} />
      </View>
      {week.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : week.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">{t("plan.loadFailed")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => week.refetch()} />
        </View>
      ) : (
        <ScrollView contentContainerClassName="gap-6 px-4 pb-8 pt-2">
          <Text className="text-lg font-medium text-black dark:text-white">
            {formatDate(date, i18n.language, { weekday: "long", day: "numeric", month: "long" })}
          </Text>
          <DailyNutrition meals={week.data.plannedMeals.filter((m) => m.date === date)} />
          {dayOf(week.data, date).map(({ slot, meals }) => (
            <View key={slot.id} className="gap-2">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-semibold uppercase text-neutral-500">
                  {mealSlotName(slot, t)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("plan.addTo", { slot: mealSlotName(slot, t) })}
                  hitSlop={12}
                  onPress={() =>
                    router.push({ pathname: "/plan/add", params: { date, mealSlotId: slot.id } })
                  }
                >
                  <Ionicons name="add-circle-outline" size={24} color="#737373" />
                </Pressable>
              </View>
              {meals.length === 0 ? (
                <Text className="text-base text-neutral-400">{t("plan.nothingPlanned")}</Text>
              ) : (
                meals.map((meal) => (
                  <Link
                    key={meal.id}
                    href={{ pathname: "/plan/meal", params: { id: meal.id, date: meal.date } }}
                    asChild
                  >
                    <Pressable className="gap-1 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
                      <Text className="text-base font-medium text-black dark:text-white">
                        {meal.recipe.title}
                      </Text>
                      <Text className="text-sm text-neutral-500">
                        {t("recipes.servings", { count: meal.servings })}
                      </Text>
                    </Pressable>
                  </Link>
                ))
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
