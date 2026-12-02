import {
  type MealPlanApplyMode,
  type MealPlanProposal,
  type Nutrition,
  type Proposal,
  type RecipeProposal,
  type ReplacementProposal,
  targetProgress,
} from "@foodie/shared";
import { useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Alert, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { formatDate } from "@/components/week-strip";
import { mealSlotName } from "@/lib/meal-plan";
import { ProposalError, useDecideProposal } from "@/lib/nutritionist";
import { formatAmount } from "@/lib/recipe-card";

/** The confirm button and what the card says once confirmed, per kind of Proposal. */
const LABELS = {
  create_recipe: { confirm: "nutritionist.proposal.save", done: "nutritionist.proposal.saved" },
  replace_planned_meal: {
    confirm: "nutritionist.proposal.replace",
    done: "nutritionist.proposal.replaced",
  },
  build_meal_plan: {
    confirm: "nutritionist.proposal.addToPlan",
    done: "nutritionist.proposal.planAdded",
  },
} as const satisfies Record<Proposal["kind"], { confirm: string; done: string }>;

/**
 * A Proposal in a Conversation (ADR 0061): what the Nutritionist suggests, with confirm and
 * reject. Nothing changes until the User confirms. `decidable` is false while the reply that
 * made it is still streaming (it is not saved yet).
 */
export function ProposalCard({
  conversationId,
  proposal,
  decidable,
}: {
  conversationId: string;
  proposal: Proposal;
  decidable: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const decide = useDecideProposal(conversationId);

  const run = (action: "confirm" | "reject", mode?: MealPlanApplyMode) =>
    decide.mutate(
      { proposalId: proposal.id, action, mode },
      {
        onError: (error) =>
          Alert.alert(
            t(
              error instanceof ProposalError && error.code === "outdated"
                ? "nutritionist.proposal.outdated"
                : "nutritionist.actionFailed",
            ),
          ),
      },
    );

  const recipeId = proposal.kind === "create_recipe" ? proposal.result?.recipeId : undefined;
  const labels = LABELS[proposal.kind];
  return (
    <View className="gap-3 self-stretch rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      {proposal.kind === "create_recipe" ? (
        <RecipeProposalBody proposal={proposal} />
      ) : proposal.kind === "replace_planned_meal" ? (
        <ReplacementProposalBody proposal={proposal} />
      ) : (
        <MealPlanProposalBody proposal={proposal} />
      )}
      {proposal.status === "pending" &&
      proposal.kind === "build_meal_plan" &&
      proposal.content.existingPlannedMeals ? (
        <View className="gap-2">
          <Text className="text-sm text-neutral-500">
            {t("nutritionist.proposal.alreadyPlanned", {
              count: proposal.content.existingPlannedMeals,
            })}
          </Text>
          <Button
            variant="secondary"
            title={t("nutritionist.proposal.replacePlan")}
            disabled={!decidable || decide.isPending}
            onPress={() => run("confirm", "replace")}
          />
        </View>
      ) : null}
      {proposal.status === "pending" ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button
              title={t(labels.confirm)}
              disabled={!decidable || decide.isPending}
              onPress={() => run("confirm", "add")}
            />
          </View>
          <View className="flex-1">
            <Button
              variant="secondary"
              title={t("nutritionist.proposal.dismiss")}
              disabled={!decidable || decide.isPending}
              onPress={() => run("reject")}
            />
          </View>
        </View>
      ) : proposal.status === "confirmed" ? (
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-sm text-neutral-500">{t(labels.done)}</Text>
          {recipeId ? (
            <Button
              variant="secondary"
              title={t("nutritionist.proposal.open")}
              onPress={() => router.push({ pathname: "/recipes/[id]", params: { id: recipeId } })}
            />
          ) : null}
        </View>
      ) : (
        <Text className="text-sm text-neutral-500">{t("nutritionist.proposal.dismissed")}</Text>
      )}
    </View>
  );
}

/** A proposed Recipe: title, Servings, Ingredients and Nutrition per serving computed by code. */
function RecipeProposalBody({ proposal }: { proposal: RecipeProposal }) {
  const { t, i18n } = useTranslation();
  const { recipe, nutrition } = proposal.content;
  const { perServing, uncounted } = nutrition;
  return (
    <>
      <Text className="text-xs uppercase text-neutral-500">
        {t("nutritionist.proposal.newRecipe")}
      </Text>
      <Text className="text-lg font-semibold text-black dark:text-white">{recipe.title}</Text>
      {recipe.description ? (
        <Text className="text-sm text-neutral-600 dark:text-neutral-400">{recipe.description}</Text>
      ) : null}
      <Text className="text-sm text-neutral-500">
        {`${t("recipeCard.servings")}: ${recipe.servings}`}
      </Text>
      <View className="gap-1">
        {recipe.ingredientGroups
          .flatMap((g) => g.ingredients)
          .map((i) => (
            <Text key={i.key} className="text-sm text-black dark:text-white">
              {`• ${i.name}${
                i.quantity
                  ? ` — ${formatAmount(i.quantity.amount, i18n.language)} ${t(`units.${i.quantity.unit}`)}`
                  : ""
              }`}
            </Text>
          ))}
      </View>
      <Text className="text-sm text-black dark:text-white">
        {`${t("recipeCard.nutrition")}: ${nutritionText(perServing, t)}`}
      </Text>
      {uncounted.length ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("recipeCard.notCounted", { names: uncounted.join(", ") })}`}
        </Text>
      ) : null}
    </>
  );
}

/**
 * A proposed swap of a Planned Meal's Recipe: the day and Meal Slot, the Recipe before and after,
 * and the day's Daily Nutrition before and after, all computed by code.
 */
function ReplacementProposalBody({ proposal }: { proposal: ReplacementProposal }) {
  const { t, i18n } = useTranslation();
  const { plannedMeal, replacement, newRecipe, day, dailyTargets } = proposal.content;
  const status = dailyTargets ? targetProgress(day.after.total, dailyTargets).day : null;
  const kcal = (n: Nutrition) => t("recipeCard.kcal", { value: Math.round(n.calories) });
  return (
    <>
      <Text className="text-xs uppercase text-neutral-500">
        {t("nutritionist.proposal.replaceMeal")}
      </Text>
      <Text className="text-sm text-neutral-500">
        {`${formatDate(plannedMeal.date, i18n.language, {
          weekday: "short",
          day: "numeric",
          month: "short",
        })} · ${mealSlotName(plannedMeal.mealSlot, t)} · ${t("recipeCard.servings")}: ${plannedMeal.servings}`}
      </Text>
      <Text className="text-sm text-neutral-500 line-through">{plannedMeal.recipe.title}</Text>
      <Text className="text-lg font-semibold text-black dark:text-white">{replacement.title}</Text>
      {newRecipe ? (
        <Text className="text-sm text-neutral-500">
          {t("nutritionist.proposal.savedAsNewRecipe")}
        </Text>
      ) : null}
      <Text className="text-sm text-black dark:text-white">
        {`${t("recipeCard.nutrition")}: ${nutritionText(replacement.perServing, t)}`}
      </Text>
      <Text className="text-sm text-black dark:text-white">
        {`${t("dailyNutrition.title")}: ${kcal(day.before.total)} → ${kcal(day.after.total)}${
          dailyTargets ? ` ${t("dailyNutrition.ofTarget", { target: kcal(dailyTargets) })}` : ""
        }${status ? ` · ${t(`dailyNutrition.status.${status}`)}` : ""}`}
      </Text>
      {day.after.uncounted ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("nutritionist.proposal.uncounted", { count: day.after.uncounted })}`}
        </Text>
      ) : null}
    </>
  );
}

/**
 * A proposed Meal Plan: each day's Planned Meals by Meal Slot, and its Daily Nutrition against the
 * Daily Targets, all computed by code.
 */
function MealPlanProposalBody({ proposal }: { proposal: MealPlanProposal }) {
  const { t, i18n } = useTranslation();
  const { mealSlots, days, dailyTargets } = proposal.content;
  const kcal = (n: Nutrition) => t("recipeCard.kcal", { value: Math.round(n.calories) });
  return (
    <>
      <Text className="text-xs uppercase text-neutral-500">
        {t("nutritionist.proposal.mealPlan")}
      </Text>
      {days.map((day) => {
        const status = dailyTargets ? targetProgress(day.nutrition.total, dailyTargets).day : null;
        return (
          <View key={day.date} className="gap-1">
            <Text className="text-sm font-semibold text-black dark:text-white">
              {formatDate(day.date, i18n.language, {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
            </Text>
            {day.meals.map((m, n) => {
              const slot = mealSlots.find((s) => s.id === m.mealSlotId);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: a saved Proposal never reorders.
                <Text key={`${m.mealSlotId}-${n}`} className="text-sm text-black dark:text-white">
                  {`${slot ? mealSlotName(slot, t) : ""}: ${m.recipe.title}${
                    m.servings === 1 ? "" : ` × ${m.servings}`
                  }`}
                </Text>
              );
            })}
            <Text className="text-sm text-neutral-500">
              {`${t("dailyNutrition.title")}: ${kcal(day.nutrition.total)}${
                dailyTargets
                  ? ` ${t("dailyNutrition.ofTarget", { target: kcal(dailyTargets) })}`
                  : ""
              }${status ? ` · ${t(`dailyNutrition.status.${status}`)}` : ""}`}
            </Text>
            {day.nutrition.uncounted ? (
              <Text className="text-sm text-amber-600 dark:text-amber-500">
                {`* ${t("nutritionist.proposal.uncounted", { count: day.nutrition.uncounted })}`}
              </Text>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

function nutritionText(n: Nutrition, t: TFunction): string {
  const grams = (value: number) => t("recipeCard.grams", { value: Math.round(value) });
  return `${t("recipeCard.kcal", { value: Math.round(n.calories) })} · ${t("recipeCard.protein")} ${grams(
    n.protein,
  )} · ${t("recipeCard.fat")} ${grams(n.fat)} · ${t("recipeCard.carbs")} ${grams(n.carbs)}`;
}
