import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { hasCurrentConsent, useHealthProfile } from "@/lib/use-health-profile";

// Translation keys are type-checked, so every Red Flag and field needs a label.

/**
 * Daily Targets as the API computed them from the Health Profile (ADR 0006).
 * Shows nothing until the User consented to the Health Profile or when they just cook.
 */
export function DailyTargetsCard() {
  const { t } = useTranslation();
  const profile = useHealthProfile();
  if (!profile.data || !hasCurrentConsent(profile.data)) return null;
  const result = profile.data.dailyTargets;
  if (result.status === "just_cook") return null;

  let body: ReactNode;
  if (result.status === "red_flags") {
    const list = result.redFlags.map((flag) => t(`targets.redFlag.${flag}`)).join(", ");
    body = <Note>{t("targets.redFlags", { list })}</Note>;
  } else if (result.status === "incomplete") {
    const list = result.missing.map((field) => t(`targets.field.${field}`)).join(", ");
    body = <Note>{t("targets.incomplete", { list })}</Note>;
  } else {
    const { calories, protein, fat, carbs } = result.targets;
    body = (
      <>
        <Text className="text-2xl font-semibold text-black dark:text-white">
          {t("targets.calories", { calories })}
        </Text>
        <Text className="text-base text-black dark:text-white">
          {t("targets.macronutrients", { protein, fat, carbs })}
        </Text>
        {result.limitsApplied.includes("max_pace") ? (
          <Note>{t("targets.maxPace", { kg: Math.abs(result.weeklyChangeKg) })}</Note>
        ) : null}
        {result.limitsApplied.includes("min_calories") ? (
          <Note>{t("targets.minCalories", { calories })}</Note>
        ) : null}
      </>
    );
  }

  return (
    <View className="w-full gap-1 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <Text className="text-sm font-medium uppercase text-neutral-500">{t("targets.title")}</Text>
      {body}
    </View>
  );
}

function Note({ children }: { children: string }) {
  return <Text className="text-sm text-neutral-600 dark:text-neutral-400">{children}</Text>;
}
