import { type Db, searchProducts } from "@foodie/db";
import {
  DIFFICULTIES,
  type PlannedMealIngredient,
  type RecipeInput,
  type RecipeProduct,
  type RecipeProposalContent,
  recipeInputSchema,
  recipeNutrition,
  UNITS,
} from "@foodie/shared";
import { z } from "zod";
import { conflictText, recipeInputConflicts, type Safety } from "./safety.js";

// New Recipes the model writes, as Proposals (ADR 0061): Ingredients matched to Products and
// Nutrition computed by code (ADR 0006), checked against the User's diet and allergies.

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
): Promise<
  | { ok: true; content: RecipeProposalContent; ingredients: PlannedMealIngredient[] }
  | { ok: false; issues: string }
> {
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
  const facts = new Map<string, RecipeProduct>(
    matched.flatMap((p) => (p ? [[p.id, p] as const] : [])),
  );
  const ingredients = recipe.ingredientGroups
    .flatMap((g) => g.ingredients)
    .map((i) => ({
      name: i.name,
      quantity: i.quantity,
      product: (i.productId && facts.get(i.productId)) || null,
    }));
  const nutrition = recipeNutrition(ingredients, recipe.servings);
  return {
    ok: true,
    ingredients,
    content: {
      recipe,
      nutrition: {
        perServing: nutrition.perServing,
        uncounted: nutrition.excluded.map((e) => e.ingredient.name),
      },
    },
  };
}

/** `recipeProposal`, refused when an Ingredient breaks the User's diet or allergies. */
export async function safeRecipeProposal(db: Db, proposed: ProposedRecipe, safety: Safety) {
  const built = await recipeProposal(db, proposed);
  if (!built.ok) return built;
  const conflicts = await recipeInputConflicts(db, built.content.recipe, safety.restrictions);
  if (conflicts.length) {
    return {
      ok: false as const,
      issues: `it breaks the user's diet or allergies: ${conflicts
        .map((c) => conflictText(c.name, c.conflict))
        .join("; ")}`,
    };
  }
  return built;
}
