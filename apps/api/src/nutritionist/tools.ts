import { type Db, searchProducts } from "@foodie/db";
import {
  DIFFICULTIES,
  type Nutrition,
  type ProductNutrition,
  type RecipeInput,
  type RecipeProposalContent,
  recipeInputSchema,
  recipeNutrition,
  UNITS,
} from "@foodie/shared";
import { type ToolSet, tool } from "ai";
import { z } from "zod";
import type { ProposalDraft } from "./proposals.js";

// The tools the Nutritionist's model may call. Each one only makes a Proposal (ADR 0050): it is
// shown to the User and changes nothing until they confirm it. Tools that build a plan
// (#74 build a Meal Plan) must not be offered on a Red Flag (ADR 0047).

export type NutritionistToolDeps = {
  db: Db;
  /** Records a Proposal of this reply and returns it with its id. */
  propose: (draft: ProposalDraft) => { id: string };
};

export function nutritionistTools({ db, propose }: NutritionistToolDeps): ToolSet {
  return {
    create_recipe: tool({
      description:
        "Propose a new Recipe for the user's Personal Recipes. The user sees it as a card and it is saved only if they confirm. Use it when the user asks for a recipe or agrees to one you suggested; write the Recipe in the user's language. Do not put nutrition numbers in it: Foodie computes them.",
      inputSchema: proposedRecipeSchema,
      execute: async (input) => {
        const result = await recipeProposal(db, input);
        if (!result.ok) {
          return { error: `The Recipe is not valid (${result.issues}). Fix it and call again.` };
        }
        const { id } = propose({ kind: "create_recipe", content: result.content });
        return {
          proposalId: id,
          shownToUser:
            "The user sees the Recipe as a card with confirm and reject; don't repeat it in full.",
          nutritionPerServingComputedByFoodie: rounded(result.content.nutrition.perServing),
        };
      },
    }),
  };
}

/** A Recipe as the model writes it: one list of Ingredients, each with a search query. */
export const proposedRecipeSchema = z.object({
  title: z.string(),
  description: z.string().describe("One or two sentences, no health claims."),
  servings: z.number().int(),
  prepMinutes: z.number().int().nullable(),
  cookMinutes: z.number().int().nullable(),
  difficulty: z.enum(DIFFICULTIES).nullable(),
  cuisine: z.string().nullable(),
  tags: z.array(z.string()),
  ingredients: z.array(
    z.object({
      name: z.string().describe("As a cook reads it, in the user's language."),
      amount: z.number().nullable(),
      unit: z.enum(UNITS).nullable().describe("Metric only; amount and unit null for 'to taste'."),
      note: z.string().nullable().describe("Preparation only, e.g. 'finely chopped'."),
      productQuery: z
        .string()
        .describe("Short generic English name of the food as bought, e.g. 'onions raw'."),
    }),
  ),
  steps: z.array(z.object({ text: z.string(), timerSeconds: z.number().int().nullable() })),
});
export type ProposedRecipe = z.infer<typeof proposedRecipeSchema>;

/**
 * The Proposal for a Recipe the model wrote: Ingredients matched to Products by the Products
 * search (the best match, as Site Import does), validated by `recipeInputSchema`, and its
 * Nutrition per serving computed from the matched Products.
 */
export async function recipeProposal(
  db: Db,
  proposed: ProposedRecipe,
): Promise<{ ok: true; content: RecipeProposalContent } | { ok: false; issues: string }> {
  const matched = await Promise.all(
    proposed.ingredients.map(async (i) => {
      const [product] = i.productQuery.trim()
        ? await searchProducts(db, i.productQuery, { limit: 1 })
        : [];
      return product ?? null;
    }),
  );
  const { prepMinutes, cookMinutes } = proposed;
  const input: RecipeInput = {
    title: proposed.title,
    description: proposed.description,
    servings: proposed.servings,
    prepMinutes,
    cookMinutes,
    totalMinutes:
      prepMinutes === null && cookMinutes === null ? null : (prepMinutes ?? 0) + (cookMinutes ?? 0),
    difficulty: proposed.difficulty,
    cuisine: proposed.cuisine,
    tags: proposed.tags,
    ingredientGroups: [
      {
        name: null,
        ingredients: proposed.ingredients.map((i, n) => ({
          key: `i${n + 1}`,
          name: i.name,
          productId: matched[n]?.id ?? null,
          quantity:
            i.amount !== null && i.unit !== null ? { amount: i.amount, unit: i.unit } : null,
          note: i.note,
        })),
      },
    ],
    steps: proposed.steps.map((s) => ({ text: s.text, timerSeconds: s.timerSeconds })),
  };
  const parsed = recipeInputSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    return { ok: false, issues };
  }

  const recipe = parsed.data;
  const facts = new Map<string, ProductNutrition>(
    matched.flatMap((p) => (p ? [[p.id, p] as const] : [])),
  );
  const nutrition = recipeNutrition(
    recipe.ingredientGroups
      .flatMap((g) => g.ingredients)
      .map((i) => ({
        name: i.name,
        quantity: i.quantity,
        product: (i.productId && facts.get(i.productId)) || null,
      })),
    recipe.servings,
  );
  return {
    ok: true,
    content: {
      recipe,
      nutrition: {
        perServing: nutrition.perServing,
        uncounted: nutrition.excluded.map((e) => e.ingredient.name),
      },
    },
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
