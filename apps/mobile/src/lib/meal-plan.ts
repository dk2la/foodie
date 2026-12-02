import {
  addDays,
  type MealPlan,
  type MealSlot,
  type PlannedMeal,
  type Recipe,
  weekStart,
} from "@foodie/shared";
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import {
  plannedIngredients,
  withChangedPlannedMeal,
  withoutPlannedMeal,
  withPlannedMeal,
} from "./meal-plan-cache";
import { queryClient, registerOfflineMutation } from "./offline";
import { refreshShoppingList } from "./shopping-list";

// The Household's Meal Plan, cached by week so the weeks the user opened stay viewable offline
// (ADR 0004). Adding, editing and removing a Planned Meal shows at once and is sent now or once
// the device is online, in the order the user made them (one queue scope, ADR 0044).

const ADD_PLANNED_MEAL = ["meal-plan", "add"];
const CHANGE_PLANNED_MEAL = ["meal-plan", "change"];
const REMOVE_PLANNED_MEAL = ["meal-plan", "remove"];
const PLANNED_MEALS_SCOPE = "planned-meals";

/** A week's cache key; titles are in the UI language, so each language has its own copy. */
const weekKey = (start: string, language?: string) =>
  language ? ["meal-plan", start, language] : ["meal-plan", start];

/** A Recipe to plan, as a list or a recipe card knows it. */
export type PlanRecipe = Omit<PlannedMeal["recipe"], "ingredients">;

type AddInput = { id: string; date: string; mealSlotId: string; recipeId: string };

registerOfflineMutation<AddInput, PlannedMeal>(queryClient, ADD_PLANNED_MEAL, {
  scope: PLANNED_MEALS_SCOPE,
  mutationFn: async (input) => {
    const res = await api["meal-plan"]["planned-meals"].$post({ json: input });
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`Adding to the Meal Plan failed with HTTP ${res.status}`);
    }
    return res.json();
  },
  onSuccess: () => refreshWhenSynced(),
});

type ChangeInput = {
  id: string;
  servings?: number;
  date?: string;
  mealSlotId?: string;
  changedAt: string;
};

registerOfflineMutation<ChangeInput, PlannedMeal | null>(queryClient, CHANGE_PLANNED_MEAL, {
  scope: PLANNED_MEALS_SCOPE,
  mutationFn: async ({ id, ...change }) => {
    const res = await api["meal-plan"]["planned-meals"][":id"].$patch({
      param: { id },
      json: change,
    });
    // Removed meanwhile (e.g. on another device): nothing left to change.
    if (res.status === 404) return null;
    if (res.status !== 200)
      throw new Error(`Changing a Planned Meal failed with HTTP ${res.status}`);
    return res.json();
  },
  onSuccess: () => refreshWhenSynced(),
  onError: () => refreshWhenSynced(),
});

registerOfflineMutation<{ id: string }>(queryClient, REMOVE_PLANNED_MEAL, {
  scope: PLANNED_MEALS_SCOPE,
  mutationFn: async ({ id }) => {
    const res = await api["meal-plan"]["planned-meals"][":id"].$delete({ param: { id } });
    if (res.status !== 204)
      throw new Error(`Removing a Planned Meal failed with HTTP ${res.status}`);
  },
  onSuccess: () => refreshWhenSynced(),
});

/**
 * Reloads the cached weeks and the Shopping List (rebuilt on the server, ADR 0064) once the last
 * queued Planned Meal edit is sent (the one finishing still counts), so a reload doesn't undo edits
 * shown ahead of the server.
 */
function refreshWhenSynced() {
  if (queryClient.isMutating({ mutationKey: ["meal-plan"] }) <= 1) {
    void queryClient.invalidateQueries({ queryKey: ["meal-plan"] });
    refreshShoppingList();
  }
}

/** Applies `update` to every cached week; the week's Monday is the second part of its key. */
function updateCachedWeeks(update: (plan: MealPlan, start: string) => MealPlan | undefined) {
  for (const [key, plan] of queryClient.getQueriesData<MealPlan>({ queryKey: ["meal-plan"] })) {
    const start = key[1];
    if (plan && typeof start === "string") queryClient.setQueryData(key, update(plan, start));
  }
}

/** The Meal Slots and Planned Meals of the week starting on Monday `start`. */
export function useMealPlanWeek(start: string) {
  const { i18n } = useTranslation();
  return useQuery(mealPlanWeekQuery(start, i18n.language));
}

/** The query of the week starting on Monday `start`, with titles in `language`. */
export function mealPlanWeekQuery(start: string, language: string) {
  return queryOptions({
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

/**
 * Changes a Planned Meal's Servings, or moves it to another date or Meal Slot (to the end there),
 * also while offline. The latest edit made on any device wins (ADR 0044).
 */
export function useChangePlannedMeal() {
  const { mutate } = useMutation<PlannedMeal | null, Error, ChangeInput>({
    mutationKey: CHANGE_PLANNED_MEAL,
  });
  return (meal: PlannedMeal, change: { servings?: number; date?: string; mealSlotId?: string }) => {
    const changed = { ...meal, ...change };
    updateCachedWeeks((plan, start) => withChangedPlannedMeal(plan, start, changed));
    mutate({ id: meal.id, ...change, changedAt: new Date().toISOString() });
  };
}

/** Removes a Planned Meal, also while offline. */
export function useRemovePlannedMeal() {
  const { mutate } = useMutation<unknown, Error, { id: string }>({
    mutationKey: REMOVE_PLANNED_MEAL,
  });
  return (id: string) => {
    updateCachedWeeks((plan) => withoutPlannedMeal(plan, id));
    mutate({ id });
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
