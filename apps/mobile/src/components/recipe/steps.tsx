import type { Recipe } from "@foodie/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, Vibration, View } from "react-native";
import { formatClock, linkedIngredients } from "@/lib/recipe-steps";

/**
 * The Recipe's Steps in order, each with its linked Ingredients and Step Timer.
 * `servings` is what the card currently shows; linked quantities follow it.
 */
export function RecipeSteps({
  recipe,
  servings,
}: {
  recipe: Pick<Recipe, "servings" | "ingredientGroups" | "steps">;
  servings: number;
}) {
  const { t } = useTranslation();
  return (
    <View className="gap-3">
      <Text className="text-xl font-semibold text-black dark:text-white">{t("recipes.steps")}</Text>
      {recipe.steps.map((step, index) => {
        const ingredients = linkedIngredients(recipe, step.ingredientIds, servings);
        return (
          <View key={step.id} className="gap-2">
            <Text className="text-sm font-medium text-neutral-500">
              {t("recipeForm.step", { number: index + 1 })}
            </Text>
            <Text className="text-base text-black dark:text-white">{step.text}</Text>
            {ingredients.length ? (
              <View className="flex-row flex-wrap gap-1.5">
                {ingredients.map((i) => (
                  <Text
                    key={i.id}
                    className="rounded-full bg-neutral-100 px-2.5 py-1 text-sm text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
                  >
                    {i.quantity ? `${i.quantity.amount} ${t(`units.${i.quantity.unit}`)} ` : ""}
                    {i.name}
                  </Text>
                ))}
              </View>
            ) : null}
            {step.timerSeconds ? <StepTimer seconds={step.timerSeconds} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/** A single countdown for one Step. Parallel timers and alerts in the background come with Cooking Mode. */
function StepTimer({ seconds }: { seconds: number }) {
  const { t } = useTranslation();
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  const left = endsAt === null ? seconds : (endsAt - now) / 1000;
  const done = endsAt !== null && left <= 0;

  useEffect(() => {
    if (endsAt === null) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [endsAt]);

  useEffect(() => {
    if (done) Vibration.vibrate([0, 500, 300, 500]);
  }, [done]);

  if (endsAt === null) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setNow(Date.now());
          setEndsAt(Date.now() + seconds * 1000);
        }}
        className="self-start rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
      >
        <Text className="text-base text-black dark:text-white">
          ⏱ {t("recipeCard.startTimer", { duration: formatClock(seconds) })}
        </Text>
      </Pressable>
    );
  }

  return (
    <View className="flex-row items-center gap-3">
      <Text
        accessibilityLiveRegion="polite"
        className={`text-2xl font-semibold tabular-nums ${done ? "text-red-600" : "text-black dark:text-white"}`}
      >
        {done ? t("recipeCard.timerDone") : formatClock(left)}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          Vibration.cancel();
          setEndsAt(null);
        }}
        className="rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
      >
        <Text className="text-base text-black dark:text-white">{t("recipeCard.stopTimer")}</Text>
      </Pressable>
    </View>
  );
}
