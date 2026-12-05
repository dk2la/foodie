import {
  type NutrientProgress,
  type Nutrition,
  type PlannedMeal,
  plannedDayNutrition,
  type TargetStatus,
  targetProgress,
} from "@foodie/shared";
import { Link } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { dayTargetsView } from "@/lib/day-targets";
import { ingredientName } from "@/lib/recipe-card";
import { hasCurrentConsent, useHealthProfile } from "@/lib/use-health-profile";

/**
 * A day's Daily Nutrition, computed on the device from the cached Meal Plan, so it follows every
 * change at once, also offline. With Daily Targets it shows progress toward them and marks a day
 * clearly over or under. What it could not count is named, so a low total is never silent.
 */
export function DailyNutrition({ meals }: { meals: readonly PlannedMeal[] }) {
  const { t } = useTranslation();
  const profile = useHealthProfile();
  const view = dayTargetsView(
    profile.data && {
      consented: hasCurrentConsent(profile.data),
      dailyTargets: profile.data.dailyTargets,
    },
  );
  const { total, excluded, notLoaded } = plannedDayNutrition(meals);
  const progress = view.kind === "targets" ? targetProgress(total, view.targets) : null;
  const excludedNames = excluded.map(({ recipe, ingredient }) =>
    t("dailyNutrition.inRecipe", { name: ingredientName(ingredient), recipe: recipe.title }),
  );
  const notLoadedTitles = [...new Set(notLoaded.map((m) => m.recipe.title))];
  const grams = (value: number) => t("recipeCard.grams", { value: Math.round(value) });
  const facts: { key: keyof Nutrition; label: string; format: (value: number) => string }[] = [
    {
      key: "calories",
      label: t("recipeCard.calories"),
      format: (value) => t("recipeCard.kcal", { value: Math.round(value) }),
    },
    { key: "protein", label: t("recipeCard.protein"), format: grams },
    { key: "fat", label: t("recipeCard.fat"), format: grams },
    { key: "carbs", label: t("recipeCard.carbs"), format: grams },
  ];

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-sm font-semibold uppercase text-neutral-500">
          {t("dailyNutrition.title")}
          {excludedNames.length || notLoadedTitles.length ? " *" : ""}
        </Text>
        {progress && meals.length ? <DayMark status={progress.day} /> : null}
      </View>
      <View className="flex-row gap-2">
        {facts.map(({ key, label, format }) => (
          <Fact
            key={key}
            label={label}
            value={format(total[key])}
            progress={progress?.[key]}
            target={
              progress
                ? t("dailyNutrition.ofTarget", { target: format(progress[key].target) })
                : null
            }
          />
        ))}
      </View>
      {view.kind === "fill_in_profile" ? (
        <Link
          href="/health-profile"
          className="text-sm text-neutral-600 underline dark:text-neutral-400"
        >
          {t("dailyNutrition.fillInProfile")}
        </Link>
      ) : null}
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

const STATUS_COLOR: Record<TargetStatus, { text: string; bar: string }> = {
  under: { text: "text-amber-600 dark:text-amber-500", bar: "bg-amber-500" },
  on_target: { text: "text-emerald-600 dark:text-emerald-500", bar: "bg-emerald-500" },
  over: { text: "text-rose-600 dark:text-rose-500", bar: "bg-rose-500" },
};

/** The day's mark against its Daily Targets, by calories. */
function DayMark({ status }: { status: TargetStatus }) {
  const { t } = useTranslation();
  return (
    <Text className={`text-sm font-medium ${STATUS_COLOR[status].text}`}>
      {t(`dailyNutrition.status.${status}`)}
    </Text>
  );
}

function Fact({
  label,
  value,
  progress,
  target,
}: {
  label: string;
  value: string;
  progress?: NutrientProgress;
  target: string | null;
}) {
  return (
    <View className="flex-1 items-center gap-1 rounded-xl bg-neutral-100 px-2 py-3 dark:bg-neutral-900">
      <Text
        className={`text-base font-semibold ${
          progress ? STATUS_COLOR[progress.status].text : "text-black dark:text-white"
        }`}
      >
        {value}
      </Text>
      {progress ? (
        <>
          <Text className="text-xs text-neutral-500" numberOfLines={1}>
            {target}
          </Text>
          <View className="h-1 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
            <View
              className={`h-1 rounded-full ${STATUS_COLOR[progress.status].bar}`}
              style={{ width: `${Math.min(progress.share, 1) * 100}%` }}
            />
          </View>
        </>
      ) : null}
      <Text className="text-xs text-neutral-500" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
