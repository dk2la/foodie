import {
  addDays,
  type MealPlan,
  type MealSlot,
  type PlannedMeal,
  type Recipe,
  weekStart,
} from "@foodie/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { plannedIngredients, withPlannedMeal } from "./meal-plan-cache";
import { queryClient, registerOfflineMutation } from "./offline";

// The Household's Meal Plan, cached by week so the weeks the user opened stay viewable offline
// (ADR 0004). Adding a Planned Meal shows at once and is sent now or once the device is online.

const ADD_PLANNED_MEAL = ["meal-plan", "add"];

/** A week's cache key; titles are in the UI language, so each language has its own copy. */
const weekKey = (start: string, language?: string) =>
  language ? ["meal-plan", start, language] : ["meal-plan", start];

/** A Recipe to plan, as a list or a recipe card knows it. */
export type PlanRecipe = Omit<PlannedMeal["recipe"], "ingredients">;

type AddInput = { id: string; date: string; mealSlotId: string; recipeId: string };

registerOfflineMutation<AddInput, PlannedMeal>(queryClient, ADD_PLANNED_MEAL, {
  mutationFn: async (input) => {
    const res = await api["meal-plan"]["planned-meals"].$post({ json: input });
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`Adding to the Meal Plan failed with HTTP ${res.status}`);
    }
    return res.json();
  },
  onSuccess: (meal) => queryClient.invalidateQueries({ queryKey: weekKey(weekStart(meal.date)) }),
});

/** The Meal Slots and Planned Meals of the week starting on Monday `start`. */
export function useMealPlanWeek(start: string) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useQuery({
    queryKey: weekKey(start, language),
    queryFn: async (): Promise<MealPlan> => {
      const res = await api["meal-plan"].$get(
        { query: { from: start, to: addDays(start, 6) } },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) {
        throw new Error(`Loading the Meal Plan failed with HTTP ${res.status}`);
      }
      return res.json();
    },
  });
}

/** Adds a Recipe to a Meal Slot on a date with the Recipe's Servings, also while offline. */
export function useAddPlannedMeal() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const { mutate } = useMutation<PlannedMeal, Error, AddInput>({ mutationKey: ADD_PLANNED_MEAL });
  return (date: string, mealSlotId: string, recipe: PlanRecipe) => {
    const input = { id: Crypto.randomUUID(), date, mealSlotId, recipeId: recipe.id };
    // Daily Nutrition counts it at once if the device has the full Recipe (its card was opened).
    const cached = queryClient.getQueryData<Recipe>(
      recipe.isCatalog
        ? ["catalog", "recipe", recipe.id, language]
        : ["recipes", recipe.id, language],
    );
    const planned = { ...recipe, ingredients: plannedIngredients(cached) };
    queryClient.setQueryData<MealPlan>(weekKey(weekStart(date), language), (plan) =>
      withPlannedMeal(plan, { ...input, position: 0, servings: recipe.servings, recipe: planned }),
    );
    mutate(input, {
      // Rejected for good (e.g. the Recipe was deleted): show what the server has.
      onError: () => queryClient.invalidateQueries({ queryKey: weekKey(weekStart(date)) }),
    });
  };
}

/** Where "Add to Meal Plan" on a recipe card goes: pick a date and a Meal Slot for `recipe`. */
export function addToPlanHref(recipe: PlanRecipe) {
  return {
    pathname: "/plan/add" as const,
    params: {
      recipeId: recipe.id,
      title: recipe.title,
      servings: String(recipe.servings),
      totalMinutes: recipe.totalMinutes === null ? "" : String(recipe.totalMinutes),
      isCatalog: recipe.isCatalog ? "1" : "",
    },
  };
}

/** A Meal Slot's name: the user's, or the default one in the UI language. */
export function mealSlotName(slot: MealSlot, t: TFunction): string {
  return slot.name ?? (slot.defaultName ? t(`mealSlots.${slot.defaultName}`) : "");
}
