import { type Db, schema } from "@foodie/db";
import {
  type DailyTargets,
  type Language,
  type PlannedMeal,
  type PlannedMealIngredient,
  type ProposalDayNutrition,
  type ProposedMealRecipe,
  plannedDayNutrition,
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

/** Who a Proposal is made for. */
export type ProposalScope = {
  householdId: string;
  language: Language;
  safety: Safety;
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
