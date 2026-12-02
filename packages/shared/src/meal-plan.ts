import { z } from "zod";
import {
  dailyNutrition,
  type Nutrition,
  type NutritionExclusionReason,
  type NutritionMeal,
  recipeNutrition,
} from "./nutrition.js";
import { RECIPE_LIMITS, type Recipe } from "./recipe.js";

type RecipeIngredient = Recipe["ingredientGroups"][number]["ingredients"][number];

// The Meal Plan: the Household's calendar of Planned Meals in Meal Slots (ADR 0031).
// Dates are calendar dates without a time zone, as ISO strings (YYYY-MM-DD), so a Planned Meal
// stays on its day wherever the device is.

/** The Meal Slots every new Household starts with, in order. */
export const DEFAULT_MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type DefaultMealSlot = (typeof DEFAULT_MEAL_SLOTS)[number];

/** The longest date range one Meal Plan request may cover. */
export const MEAL_PLAN_MAX_DAYS = 62;

/**
 * Meal Slot. A default one has `defaultName` and a null `name`, and the app names it in the UI
 * language; a renamed or added one has the `name` the user typed.
 */
export type MealSlot = {
  id: string;
  name: string | null;
  defaultName: DefaultMealSlot | null;
  position: number;
};

/** Planned Meal: a Recipe in a Meal Slot on a date, with its own Servings. */
export type PlannedMeal = {
  id: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  mealSlotId: string;
  /** Order among the Planned Meals of the same Meal Slot and date. */
  position: number;
  servings: number;
  /** The Recipe, titled in the UI language; `isCatalog` for a Catalog Recipe. */
  recipe: {
    id: string;
    title: string;
    servings: number;
    totalMinutes: number | null;
    isCatalog: boolean;
    /**
     * The Recipe's Ingredients with their Product facts, so the device computes Daily Nutrition
     * (ADR 0024). Null only on the device, for a Planned Meal added offline whose Recipe it hasn't
     * loaded yet; the API always sends them.
     */
    ingredients: PlannedMealIngredient[] | null;
  };
};

/** An Ingredient of a planned Recipe: its name in the UI language, quantity and Product. */
export type PlannedMealIngredient = Pick<RecipeIngredient, "name" | "quantity" | "product">;

/** The Meal Plan for a date range. */
export type MealPlan = { mealSlots: MealSlot[]; plannedMeals: PlannedMeal[] };

/** A day's Daily Nutrition and what it could not count. */
export type DayNutrition = {
  /** Unrounded; without the Ingredients and Planned Meals below. */
  total: Nutrition;
  /** Ingredients left out of Nutrition, each once per Recipe. */
  excluded: {
    recipe: PlannedMeal["recipe"];
    ingredient: PlannedMealIngredient;
    reason: NutritionExclusionReason;
  }[];
  /** Planned Meals whose Recipe the device hasn't loaded, so they aren't counted at all. */
  notLoaded: PlannedMeal[];
};

/**
 * Daily Nutrition of one day's Planned Meals: each Recipe's Nutrition per serving times the
 * Planned Meal's Servings (ADR 0031: batch cooking counts on the day it is planned).
 */
export function plannedDayNutrition(meals: readonly PlannedMeal[]): DayNutrition {
  const counted: NutritionMeal[] = [];
  const excluded: DayNutrition["excluded"] = [];
  const notLoaded: PlannedMeal[] = [];
  const seen = new Map<string, Nutrition>();
  for (const meal of meals) {
    const { recipe } = meal;
    if (recipe.ingredients === null) {
      notLoaded.push(meal);
      continue;
    }
    let perServing = seen.get(recipe.id);
    if (!perServing) {
      const result = recipeNutrition(recipe.ingredients, recipe.servings);
      perServing = result.perServing;
      seen.set(recipe.id, perServing);
      for (const { ingredient, reason } of result.excluded) {
        excluded.push({ recipe, ingredient, reason });
      }
    }
    counted.push({ perServing, servings: meal.servings });
  }
  return { total: dailyNutrition(counted), excluded, notLoaded };
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The ISO date `days` days after `date` (before, if negative). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The number of days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The Monday of the week `date` is in. */
export function weekStart(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

/** The seven dates of the week starting at `start`. */
export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The device's local calendar date of `date` (today by default). */
export function toIsoDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const isoDateSchema = z.string().refine(isIsoDate, "must be a date as YYYY-MM-DD");

/**
 * A Planned Meal to add. The app picks `id`, so an add queued offline and sent twice is saved once.
 * Null `servings` means the Recipe's Servings.
 */
export const plannedMealInputSchema = z.object({
  id: z.uuid(),
  date: isoDateSchema,
  mealSlotId: z.uuid(),
  recipeId: z.uuid(),
  servings: z.number().int().positive().max(RECIPE_LIMITS.servings).nullable().default(null),
});
export type PlannedMealInput = z.input<typeof plannedMealInputSchema>;
export type ValidPlannedMealInput = z.output<typeof plannedMealInputSchema>;

/**
 * An edit of a Planned Meal: new Servings, or a move to another date or Meal Slot (it goes to the
 * end of that Meal Slot). `changedAt` is when the user made it on the device; the server keeps the
 * latest edit of the row (ADR 0015, ADR 0044).
 */
export const plannedMealChangeSchema = z
  .object({
    servings: z.number().int().positive().max(RECIPE_LIMITS.servings).optional(),
    date: isoDateSchema.optional(),
    mealSlotId: z.uuid().optional(),
    changedAt: z.iso.datetime({ offset: true }),
  })
  .refine((c) => c.servings !== undefined || c.date !== undefined || c.mealSlotId !== undefined, {
    message: "must change servings, date or mealSlotId",
  });
export type PlannedMealChange = z.input<typeof plannedMealChangeSchema>;
export type ValidPlannedMealChange = z.output<typeof plannedMealChangeSchema>;

/** An inclusive date range of at most MEAL_PLAN_MAX_DAYS days. */
export const mealPlanRangeSchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine(({ from, to }) => from <= to && to < addDays(from, MEAL_PLAN_MAX_DAYS), {
    message: `must be from <= to, at most ${MEAL_PLAN_MAX_DAYS} days`,
  });
