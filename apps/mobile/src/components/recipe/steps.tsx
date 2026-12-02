import type { Recipe } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { linkedIngredients } from "@/lib/recipe-steps";
import { StepTimer } from "./step-timer";

/**
 * The Recipe's Steps in order, each with its linked Ingredients and Step Timer.
 * `servings` is what the card currently shows; linked quantities follow it. Step Timers are the
 * app-wide ones, so a timer started here also shows in Cooking Mode and the other way round.
 */
export function RecipeSteps({
  recipe,
  servings,
}: {
  recipe: Pick<Recipe, "id" | "title" | "servings" | "ingredientGroups" | "steps">;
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
            {step.timerSeconds ? (
              <StepTimer
                stepId={step.id}
                seconds={step.timerSeconds}
                label={{ recipeId: recipe.id, recipeTitle: recipe.title, stepNumber: index + 1 }}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
