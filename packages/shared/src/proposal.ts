import type { DailyTargets } from "./daily-targets.js";
import type { MealSlot } from "./meal-plan.js";
import type { Nutrition } from "./nutrition.js";
import type { ValidRecipeInput } from "./recipe.js";

// GLOSSARY: Proposal. A change the Nutritionist suggests in a Conversation, applied only when the
// User confirms it (ADR 0006, ADR 0061). Each kind has its content (what the change is, with every
// number computed by code) and its result (what confirming made). New kinds join the `Proposal`
// union.

export const PROPOSAL_STATUSES = ["pending", "confirmed", "rejected"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

type ProposalOf<Kind extends string, Content, Result> = {
  id: string;
  kind: Kind;
  status: ProposalStatus;
  content: Content;
  /** What confirming made; null until confirmed. */
  result: Result | null;
  createdAt: string;
};

/** A new Personal Recipe, ready to save as it is. */
export type RecipeProposalContent = {
  /** Valid by `recipeInputSchema`, with Ingredients matched to Products. */
  recipe: ValidRecipeInput;
  /** Computed by code from the matched Products (ADR 0006), never by the model. */
  nutrition: {
    perServing: Nutrition;
    /** Names of the Ingredients left out of Nutrition (no Product, quantity or conversion). */
    uncounted: string[];
  };
};

export type RecipeProposal = ProposalOf<
  "create_recipe",
  RecipeProposalContent,
  { recipeId: string }
>;

/** A Recipe as a Proposal about the Meal Plan shows it, with Nutrition per serving by code. */
export type ProposedMealRecipe = {
  /** Null for a new Recipe, saved as a Personal Recipe on confirming. */
  id: string | null;
  title: string;
  isCatalog: boolean;
  perServing: Nutrition;
};

/** A day's Daily Nutrition, computed by code (ADR 0006). */
export type ProposalDayNutrition = {
  total: Nutrition;
  /** Ingredients left out of the total (no Product, quantity or conversion). */
  uncounted: number;
};

/** Swaps the Recipe of one Planned Meal; its date, Meal Slot and Servings stay. */
export type ReplacementProposalContent = {
  plannedMealId: string;
  /** The Planned Meal as it was proposed on: confirming fails as outdated once it changed. */
  plannedMeal: {
    date: string;
    mealSlot: MealSlot;
    servings: number;
    recipe: ProposedMealRecipe & { id: string };
  };
  /** The Recipe it becomes: an existing Personal or Catalog Recipe, or a new one. */
  replacement: ProposedMealRecipe;
  /** The new Recipe, when `replacement.id` is null. */
  newRecipe: RecipeProposalContent | null;
  /** The day's Daily Nutrition now and after the swap. */
  day: { before: ProposalDayNutrition; after: ProposalDayNutrition };
  /** The User's Daily Targets when they have them (ADR 0006), else null. */
  dailyTargets: DailyTargets | null;
};

export type ReplacementProposal = ProposalOf<
  "replace_planned_meal",
  ReplacementProposalContent,
  /** The Recipe the Planned Meal now has: the new Personal Recipe's id for a new one. */
  { plannedMealId: string; recipeId: string }
>;

/** How confirming a Meal Plan puts it in: next to the Planned Meals there, or instead of them. */
export const MEAL_PLAN_APPLY_MODES = ["add", "replace"] as const;
export type MealPlanApplyMode = (typeof MEAL_PLAN_APPLY_MODES)[number];

/** Planned Meals for each day of a date range, from existing Recipes. */
export type MealPlanProposalContent = {
  /** The inclusive range, YYYY-MM-DD; every day in it has Planned Meals. */
  from: string;
  to: string;
  /** The Household's Meal Slots, to name them. */
  mealSlots: MealSlot[];
  days: {
    date: string;
    meals: { mealSlotId: string; servings: number; recipe: ProposedMealRecipe & { id: string } }[];
    /** The day's Daily Nutrition from these Planned Meals alone, within the safe limits. */
    nutrition: ProposalDayNutrition;
  }[];
  /** The User's Daily Targets when they have them (ADR 0006), else null. */
  dailyTargets: DailyTargets | null;
  /** Planned Meals the range had when proposed: replacing removes them. */
  existingPlannedMeals: number;
};

export type MealPlanProposal = ProposalOf<
  "build_meal_plan",
  MealPlanProposalContent,
  { mode: MealPlanApplyMode; plannedMealIds: string[] }
>;

export type Proposal = RecipeProposal | ReplacementProposal | MealPlanProposal;
export type ProposalKind = Proposal["kind"];

export const PROPOSAL_KINDS = [
  "create_recipe",
  "replace_planned_meal",
  "build_meal_plan",
] as const satisfies readonly ProposalKind[];

/** Proposals that change the Meal Plan: never made or applied on a Red Flag (ADR 0047). */
export const MEAL_PLAN_PROPOSAL_KINDS = [
  "replace_planned_meal",
  "build_meal_plan",
] as const satisfies readonly ProposalKind[];
