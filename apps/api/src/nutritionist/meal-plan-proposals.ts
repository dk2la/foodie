import { type Db, schema } from "@foodie/db";
import {
  addDays,
  type DailyTargets,
  daysBetween,
  isIsoDate,
  type Language,
  type MealPlanProposalContent,
  type PlannedMeal,
  type PlannedMealIngredient,
  type ProposalDayNutrition,
  type ProposedMealRecipe,
  planDayProblems,
  plannedDayNutrition,
  RECIPE_LIMITS,
  type ReplacementProposalContent,
  recipeNutrition,
} from "@foodie/shared";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getMealPlan, recipeIngredientsOf } from "../meal-plan.js";
import { isUuid } from "../recipes.js";
import { proposedRecipeSchema, safeRecipeProposal } from "./recipe-proposals.js";
import { type Safety, unplannableRecipeIds } from "./safety.js";

// Proposals that change the Meal Plan (#73, #74): built by code from the model's choice of
// Recipes, with Daily Nutrition computed here (ADR 0006), and never on a Red Flag (ADR 0047).

const { plannedMeals, recipes, recipeTranslations } = schema;

/** The longest Meal Plan the Nutritionist proposes at once, in days. */
export const PROPOSED_PLAN_MAX_DAYS = 7;
/** How far ahead a proposed Meal Plan may start, in days from today. */
export const PROPOSED_PLAN_MAX_LEAD_DAYS = 28;

/** Who a Proposal is made for. */
export type ProposalScope = {
  householdId: string;
  language: Language;
  safety: Safety;
  /** The User's calendar date, YYYY-MM-DD. */
  today: string;
  /** The User's Daily Targets; null without them (no Health Profile, Goal just to cook). */
  dailyTargets: DailyTargets | null;
};

type Built<Content> = { ok: true; content: Content } | { ok: false; issues: string };

/** A Recipe the Household may plan, with what Daily Nutrition needs. */
export type PlannableRecipe = {
  recipe: ProposedMealRecipe & { id: string };
  servings: number;
  totalMinutes: number | null;
  ingredients: PlannedMealIngredient[];
  /** Ingredients left out of its Nutrition. */
  uncounted: number;
};

/**
 * The Household's Personal Recipes and Catalog Recipes among `ids`, titled in `language`, with
 * Nutrition per serving computed by code. Ids that aren't such Recipes are left out.
 */
export async function plannableRecipes(
  db: Db,
  householdId: string,
  ids: readonly string[],
  language: Language,
): Promise<Map<string, PlannableRecipe>> {
  const valid = [...new Set(ids)].filter(isUuid);
  const found = new Map<string, PlannableRecipe>();
  if (!valid.length) return found;
  const rows = await db
    .select({
      id: recipes.id,
      title: sql<string>`coalesce(${recipeTranslations.title}, ${recipes.title})`,
      servings: recipes.servings,
      totalMinutes: recipes.totalMinutes,
      isCatalog: sql<boolean>`${recipes.householdId} is null`,
    })
    .from(recipes)
    .leftJoin(
      recipeTranslations,
      and(eq(recipeTranslations.recipeId, recipes.id), eq(recipeTranslations.language, language)),
    )
    .where(
      and(
        inArray(recipes.id, valid),
        or(eq(recipes.householdId, householdId), isNull(recipes.householdId)),
      ),
    );
  const ingredients = await recipeIngredientsOf(
    db,
    rows.map((r) => r.id),
    language,
  );
  for (const { id, title, servings, totalMinutes, isCatalog } of rows) {
    const list = ingredients.get(id) ?? [];
    const nutrition = recipeNutrition(list, servings);
    found.set(id, {
      recipe: { id, title, isCatalog, perServing: nutrition.perServing },
      servings,
      totalMinutes,
      ingredients: list,
      uncounted: nutrition.excluded.length,
    });
  }
  return found;
}

/** What the model names to replace a Planned Meal. */
export const proposedReplacementSchema = z.object({
  plannedMealId: z.string().describe("The Planned Meal id from the Meal Plan above."),
  recipeId: z
    .string()
    .nullable()
    .describe(
      "The id of an existing Recipe: a Personal Recipe listed above or one find_recipes returned. Null when newRecipe is given.",
    ),
  newRecipe: proposedRecipeSchema
    .nullable()
    .describe("A new Recipe, written as for create_recipe. Null when recipeId is given."),
});
export type ProposedReplacement = z.infer<typeof proposedReplacementSchema>;

/**
 * The Proposal to swap the Recipe of one of the Household's Planned Meals: the replacement is
 * checked against the User's diet and allergies, and the day's Daily Nutrition before and after
 * is computed by code.
 */
export async function replacementProposal(
  db: Db,
  scope: ProposalScope,
  input: ProposedReplacement,
): Promise<Built<ReplacementProposalContent>> {
  const { householdId, language, safety } = scope;
  if (safety.redFlags.length) {
    return { ok: false, issues: "the user has a Red Flag: Foodie changes no Meal Plan for them" };
  }
  if ((input.recipeId === null) === (input.newRecipe === null)) {
    return { ok: false, issues: "give exactly one of recipeId and newRecipe" };
  }
  const [row] = isUuid(input.plannedMealId)
    ? await db
        .select({ date: plannedMeals.date })
        .from(plannedMeals)
        .where(
          and(eq(plannedMeals.id, input.plannedMealId), eq(plannedMeals.householdId, householdId)),
        )
    : [];
  if (!row) return { ok: false, issues: "plannedMealId is not a Planned Meal of the user" };
  const plan = await getMealPlan(db, householdId, { from: row.date, to: row.date }, language);
  const meal = plan.plannedMeals.find((m) => m.id === input.plannedMealId);
  const mealSlot = plan.mealSlots.find((s) => s.id === meal?.mealSlotId);
  if (!meal || !mealSlot) return { ok: false, issues: "the Planned Meal was just removed" };

  let replacement: ProposedMealRecipe;
  let replacementServings: number;
  let ingredients: PlannedMealIngredient[];
  let newRecipe: ReplacementProposalContent["newRecipe"] = null;
  if (input.newRecipe) {
    const built = await safeRecipeProposal(db, input.newRecipe, safety);
    if (!built.ok) return built;
    newRecipe = built.content;
    replacement = {
      id: null,
      title: built.content.recipe.title,
      isCatalog: false,
      perServing: built.content.nutrition.perServing,
    };
    replacementServings = built.content.recipe.servings;
    ingredients = built.ingredients;
  } else {
    const recipeId = input.recipeId ?? "";
    const found = (await plannableRecipes(db, householdId, [recipeId], language)).get(recipeId);
    if (!found) {
      return { ok: false, issues: "recipeId is not a Personal or Catalog Recipe of the user" };
    }
    if ((await unplannableRecipeIds(db, householdId, [recipeId], safety.restrictions)).size) {
      return {
        ok: false,
        issues: `"${found.recipe.title}" does not fit the user's diet or allergies; pick another Recipe`,
      };
    }
    if (recipeId === meal.recipe.id) {
      return { ok: false, issues: "that Recipe is already the Planned Meal's Recipe" };
    }
    replacement = found.recipe;
    replacementServings = found.servings;
    ingredients = found.ingredients;
  }

  const day = plan.plannedMeals.filter((m) => m.date === meal.date);
  const swapped = day.map(
    (m): PlannedMeal =>
      m.id === meal.id
        ? {
            ...m,
            recipe: {
              ...m.recipe,
              id: replacement.id ?? "new",
              servings: replacementServings,
              ingredients,
            },
          }
        : m,
  );
  const current = recipeNutrition(meal.recipe.ingredients ?? [], meal.recipe.servings);
  return {
    ok: true,
    content: {
      plannedMealId: meal.id,
      plannedMeal: {
        date: meal.date,
        mealSlot,
        servings: meal.servings,
        recipe: {
          id: meal.recipe.id,
          title: meal.recipe.title,
          isCatalog: meal.recipe.isCatalog,
          perServing: current.perServing,
        },
      },
      replacement,
      newRecipe,
      day: { before: dayNutrition(day), after: dayNutrition(swapped) },
      dailyTargets: scope.dailyTargets,
    },
  };
}

function dayNutrition(meals: PlannedMeal[]): ProposalDayNutrition {
  const { total, excluded } = plannedDayNutrition(meals);
  return { total, uncounted: excluded.length };
}

/** What the model names to build a Meal Plan. */
export const proposedMealPlanSchema = z.object({
  from: z.string().describe("First day, YYYY-MM-DD, today or later."),
  to: z.string().describe(`Last day, YYYY-MM-DD; at most ${PROPOSED_PLAN_MAX_DAYS} days in all.`),
  meals: z
    .array(
      z.object({
        date: z.string().describe("YYYY-MM-DD, within from and to."),
        mealSlotId: z.string().describe("A Meal Slot id from above."),
        recipeId: z
          .string()
          .describe("A Personal Recipe id from above or a Recipe id find_recipes returned."),
        servings: z
          .number()
          .int()
          .describe(
            "Servings to plan. Daily Nutrition counts every serving planned, so plan the user's own portions (usually 1).",
          ),
      }),
    )
    .describe("Planned Meals for every day from `from` to `to`."),
});
export type ProposedMealPlan = z.infer<typeof proposedMealPlanSchema>;

/**
 * The Proposal of a Meal Plan from the Household's Recipes: every day and Meal Slot checked, the
 * Recipes checked against the User's diet and allergies, each day's Daily Nutrition computed by
 * code and held to the safe limits (a plan breaking them is not proposed).
 */
export async function mealPlanProposal(
  db: Db,
  scope: ProposalScope,
  input: ProposedMealPlan,
): Promise<Built<MealPlanProposalContent>> {
  const { householdId, language, safety, today } = scope;
  const refuse = (issues: string) => ({ ok: false as const, issues });
  if (safety.redFlags.length) {
    return refuse("the user has a Red Flag: Foodie builds no Meal Plan for them");
  }
  const { from, to, meals } = input;
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) {
    return refuse("from and to must be dates as YYYY-MM-DD, from <= to");
  }
  if (from < today || daysBetween(today, from) > PROPOSED_PLAN_MAX_LEAD_DAYS) {
    return refuse(`from must be between today and ${PROPOSED_PLAN_MAX_LEAD_DAYS} days ahead`);
  }
  const dates = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  if (dates.length > PROPOSED_PLAN_MAX_DAYS) {
    return refuse(`a Meal Plan covers at most ${PROPOSED_PLAN_MAX_DAYS} days`);
  }
  const issues: string[] = [];
  const outside = meals.filter((m) => m.date < from || m.date > to || !isIsoDate(m.date));
  if (outside.length)
    issues.push(`meals outside from..to: ${outside.map((m) => m.date).join(", ")}`);
  const empty = dates.filter((d) => !meals.some((m) => m.date === d));
  if (empty.length) issues.push(`days without meals: ${empty.join(", ")}`);
  if (meals.some((m) => m.servings < 1 || m.servings > RECIPE_LIMITS.servings)) {
    issues.push(`servings must be 1 to ${RECIPE_LIMITS.servings}`);
  }

  const [slots, existing] = await Promise.all([
    getMealPlan(db, householdId, { from, to }, language),
    plannableRecipes(
      db,
      householdId,
      meals.map((m) => m.recipeId),
      language,
    ),
  ]);
  const slotIds = new Set(slots.mealSlots.map((s) => s.id));
  const unknownSlots = [...new Set(meals.map((m) => m.mealSlotId))].filter(
    (id) => !slotIds.has(id),
  );
  if (unknownSlots.length) issues.push(`unknown mealSlotId: ${unknownSlots.join(", ")}`);
  const unknownRecipes = [...new Set(meals.map((m) => m.recipeId))].filter(
    (id) => !existing.has(id),
  );
  if (unknownRecipes.length) {
    issues.push(`not a Personal or Catalog Recipe of the user: ${unknownRecipes.join(", ")}`);
  }
  const unfit = await unplannableRecipeIds(
    db,
    householdId,
    [...existing.keys()],
    safety.restrictions,
  );
  if (unfit.size) {
    const titles = [...unfit].map((id) => `"${existing.get(id)?.recipe.title}" (${id})`);
    issues.push(`these break the user's diet or allergies, pick others: ${titles.join(", ")}`);
  }
  if (issues.length) return refuse(issues.join("; "));

  const days = dates.map((date) => {
    const planned = meals
      .filter((m) => m.date === date)
      .map((m) => ({ ...m, found: existing.get(m.recipeId) as PlannableRecipe }))
      // In the Household's Meal Slot order, as the Meal Plan shows them.
      .sort(
        (a, b) =>
          slots.mealSlots.findIndex((s) => s.id === a.mealSlotId) -
          slots.mealSlots.findIndex((s) => s.id === b.mealSlotId),
      );
    const { total, excluded } = plannedDayNutrition(
      planned.map(
        (m, position): PlannedMeal => ({
          id: `${date}-${position}`,
          date,
          mealSlotId: m.mealSlotId,
          position,
          servings: m.servings,
          recipe: {
            id: m.recipeId,
            title: m.found.recipe.title,
            servings: m.found.servings,
            totalMinutes: m.found.totalMinutes,
            isCatalog: m.found.recipe.isCatalog,
            ingredients: m.found.ingredients,
          },
        }),
      ),
    );
    return {
      date,
      meals: planned.map((m) => ({
        mealSlotId: m.mealSlotId,
        servings: m.servings,
        recipe: m.found.recipe,
      })),
      nutrition: { total, uncounted: excluded.length },
    };
  });

  const problems = planDayProblems(
    days.map((d) => ({ date: d.date, total: d.nutrition.total })),
    { minimumCalories: safety.minimumDayCalories, dailyTargets: scope.dailyTargets },
  );
  if (problems.length) {
    return refuse(
      `it breaks the safe limits, so it is not shown: ${problems
        .map((p) =>
          p.kind === "below_safe_minimum"
            ? `${p.date} has ${p.calories} kcal, below the safe minimum of ${p.minimum} kcal`
            : `${p.date} has ${p.calories} kcal, clearly under the Daily Targets of ${p.target} kcal`,
        )
        .join("; ")}. Add meals or servings so every day reaches it`,
    );
  }

  return {
    ok: true,
    content: {
      from,
      to,
      mealSlots: slots.mealSlots,
      days,
      dailyTargets: scope.dailyTargets,
      existingPlannedMeals: slots.plannedMeals.length,
    },
  };
}
