import type { Db } from "@foodie/db";
import { healthProfileFilters, type Nutrition } from "@foodie/shared";
import { type ToolSet, tool } from "ai";
import { z } from "zod";
import { listCatalog } from "../catalog.js";
import { listRecipes } from "../recipes.js";
import {
  mealPlanProposal,
  type ProposalScope,
  plannableRecipes,
  proposedMealPlanSchema,
  proposedReplacementSchema,
  replacementProposal,
} from "./meal-plan-proposals.js";
import type { ProposalDraft } from "./proposals.js";
import { proposedRecipeSchema, safeRecipeProposal } from "./recipe-proposals.js";

export type { ProposedRecipe } from "./recipe-proposals.js";

// The tools the Nutritionist's model may call. Each one that changes something only makes a
// Proposal (ADR 0061): it is shown to the User and changes nothing until they confirm it.
// Tools that change the Meal Plan are not offered on a Red Flag (ADR 0047), and their Proposals
// re-check it themselves.

export type NutritionistToolDeps = ProposalScope & {
  db: Db;
  /** Records a Proposal of this reply and returns it with its id. */
  propose: (draft: ProposalDraft) => { id: string };
};

/** How many Recipes `find_recipes` returns from each of Personal Recipes and the Catalog. */
export const FOUND_RECIPES = 5;

export function nutritionistTools(deps: NutritionistToolDeps): ToolSet {
  const { db, propose, safety } = deps;
  const invalid = (what: string, issues: string) => ({
    error: `The ${what} is not valid (${issues}). Fix it and call again, or tell the user.`,
  });
  const tools: ToolSet = {
    create_recipe: tool({
      description:
        "Propose a new Recipe for the user's Personal Recipes. The user sees it as a card and it is saved only if they confirm. Use it when the user asks for a recipe or agrees to one you suggested; write the Recipe in the user's language. Do not put nutrition numbers in it: Foodie computes them.",
      inputSchema: proposedRecipeSchema,
      execute: async (input) => {
        const result = await safeRecipeProposal(db, input, safety);
        if (!result.ok) return invalid("Recipe", result.issues);
        const { id } = propose({ kind: "create_recipe", content: result.content });
        return {
          proposalId: id,
          shownToUser:
            "The user sees the Recipe as a card with confirm and reject; don't repeat it in full.",
          nutritionPerServingComputedByFoodie: rounded(result.content.nutrition.perServing),
        };
      },
    }),
    find_recipes: tool({
      description:
        "Search the user's Personal Recipes and Foodie's catalog by words of a title or ingredients. Only Recipes that fit the user's diet and allergies are returned, with their ids and nutrition per serving computed by Foodie.",
      inputSchema: z.object({
        query: z.string().describe("A few words, e.g. 'chicken salad' or 'oats'."),
      }),
      execute: async ({ query }) => {
        const filters = healthProfileFilters(safety.restrictions);
        const [personal, catalog] = await Promise.all([
          listRecipes(db, deps.householdId, null, { q: query, language: deps.language, filters }),
          listCatalog(
            db,
            { language: deps.language, photos: null },
            { offset: 0, limit: FOUND_RECIPES, q: query, filters },
          ),
        ]);
        const ids = [...personal.slice(0, FOUND_RECIPES), ...catalog.recipes].map((r) => r.id);
        const found = await plannableRecipes(db, deps.householdId, ids, deps.language);
        return {
          recipes: ids.flatMap((id) => {
            const r = found.get(id);
            if (!r) return [];
            return [
              {
                recipeId: id,
                title: r.recipe.title,
                source: r.recipe.isCatalog ? "catalog" : "personal",
                servings: r.servings,
                totalMinutes: r.totalMinutes,
                nutritionPerServingComputedByFoodie: rounded(r.recipe.perServing),
                ingredientsNotCounted: r.uncounted,
              },
            ];
          }),
        };
      },
    }),
  };
  if (safety.redFlags.length) return tools;
  return {
    ...tools,
    replace_planned_meal: tool({
      description:
        "Propose replacing the Recipe of one Planned Meal with an existing Recipe (a Personal Recipe above or one from find_recipes) or a new one. The date, Meal Slot and servings stay. The user sees the change and its effect on the day's nutrition, computed by Foodie, and the Meal Plan changes only if they confirm.",
      inputSchema: proposedReplacementSchema,
      execute: async (input) => {
        const result = await replacementProposal(db, deps, input);
        if (!result.ok) return invalid("replacement", result.issues);
        const { id } = propose({ kind: "replace_planned_meal", content: result.content });
        const { before, after } = result.content.day;
        return {
          proposalId: id,
          shownToUser:
            "The user sees the replacement as a card with confirm and reject; don't repeat it in full.",
          dayNutritionComputedByFoodie: {
            before: rounded(before.total),
            after: rounded(after.total),
          },
        };
      },
    }),
    build_meal_plan: tool({
      description:
        "Propose a Meal Plan for a date range: Planned Meals for every day, in the user's Meal Slots, from existing Recipes (Personal Recipes above or ones find_recipes returned). Foodie computes each day's nutrition and refuses a plan whose days fall below safe limits. The user sees it as one card and chooses to add it to the Meal Plan or replace what is planned on those days; nothing changes until they confirm.",
      inputSchema: proposedMealPlanSchema,
      execute: async (input) => {
        const result = await mealPlanProposal(db, deps, input);
        if (!result.ok) return invalid("Meal Plan", result.issues);
        const { id } = propose({ kind: "build_meal_plan", content: result.content });
        return {
          proposalId: id,
          shownToUser:
            "The user sees the Meal Plan as a card with every day's nutrition; don't repeat it in full.",
          dailyNutritionComputedByFoodie: result.content.days.map((d) => ({
            date: d.date,
            total: rounded(d.nutrition.total),
          })),
        };
      },
    }),
  };
}

function rounded(n: Nutrition): Nutrition {
  return {
    calories: Math.round(n.calories),
    protein: Math.round(n.protein),
    fat: Math.round(n.fat),
    carbs: Math.round(n.carbs),
  };
}
