import { randomUUID } from "node:crypto";
import { type Db, type ProductRow, schema, searchProducts } from "@foodie/db";
import { DIFFICULTIES, UNITS } from "@foodie/shared";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { CatalogRecipeSeed } from "./catalog.js";
import { type CatalogVerification, verifyCatalogRecipe } from "./catalog-verification.js";

// Generating Catalog Recipes offline (ADR 0009, ADR 0032): a model plans dishes and writes each
// Recipe in English, the Products search finds candidates for every Ingredient, the model picks
// one (or none), and `verifyCatalogRecipe` decides from the Products database whether the
// Recipe may be seeded or must be reviewed. Translations (#24) and photos (#25) come later.

/** Asks a model for an object matching `schema` (structured output). */
export type Ask = <T>(request: {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
}) => Promise<T>;

/** A Product the search found for an Ingredient. */
export type ProductCandidate = { fdcId: number; name: string; caloriesPer100g: number };

/** Finds candidate Products for a search query, best first. */
export type FindProducts = (query: string) => Promise<ProductCandidate[]>;

export type Dish = { title: string; cuisine: string };

export const dishPlanSchema = z.object({
  dishes: z.array(z.object({ title: z.string(), cuisine: z.string() })),
});

const PLAN_SYSTEM = `You plan the recipe catalog of a cooking app for home cooks worldwide.
Propose well-known classic dishes from many cuisines (Italian, French, Spanish, Greek, Middle Eastern, Indian, Chinese, Japanese, Korean, Thai, Vietnamese, Mexican, American, Russian and Eastern European, North African and others), mixing breakfasts, soups, salads, mains, sides, baking and desserts.
Every dish must be cookable in a home kitchen with supermarket ingredients. Use the dish's common English name.
Do not propose any dish from the list of existing titles, nor a near-duplicate of one.`;

/** Asks the model for `count` new dishes; drops ones already in the catalog or repeated. */
export async function planDishes(
  ask: Ask,
  { count, existingTitles }: { count: number; existingTitles: readonly string[] },
): Promise<Dish[]> {
  const { dishes } = await ask({
    schema: dishPlanSchema,
    system: PLAN_SYSTEM,
    prompt: JSON.stringify({ count, existingTitles }),
  });
  const seen = new Set(existingTitles.map(titleKey));
  return dishes
    .filter((dish) => {
      const key = titleKey(dish.title);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, count);
}

function titleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export const generatedRecipeSchema = z.object({
  title: z.string(),
  description: z.string(),
  servings: z.number().int(),
  prepMinutes: z.number().int().nullable(),
  cookMinutes: z.number().int().nullable(),
  difficulty: z.enum(DIFFICULTIES),
  tags: z.array(z.string()),
  ingredientGroups: z.array(
    z.object({
      name: z.string().nullable(),
      ingredients: z.array(
        z.object({
          key: z.string(),
          name: z.string(),
          amount: z.number().nullable(),
          unit: z.enum(UNITS).nullable(),
          note: z.string().nullable(),
          productQuery: z.string(),
        }),
      ),
    }),
  ),
  steps: z.array(
    z.object({
      text: z.string(),
      timerSeconds: z.number().int().nullable(),
      ingredientKeys: z.array(z.string()),
    }),
  ),
});
export type GeneratedRecipe = z.infer<typeof generatedRecipeSchema>;

const RECIPE_SYSTEM = `You write recipes for a cooking app, in clear plain English, for home cooks.
Write the classic, authentic home version of the dish you are given.

Rules:
- servings: 2 to 6. Quantities are for that many servings and must be realistic.
- Units: only ${UNITS.join(", ")}. Weigh solids in g (flour, meat, vegetables, cheese, rice, pasta); liquids in ml; tsp/tbsp only for spices, oils, sauces and similar small amounts; pcs only for eggs and whole fruit or vegetables (1 onion, 2 lemons). Never use cups, cloves, pinches or cans: convert them.
- Salt, pepper and similar "to taste" items: amount and unit null, note "to taste".
- Each Ingredient has a short unique key (e.g. "onion"), a name as a cook reads it ("Yellow onion"), and a note for preparation only ("finely chopped").
- productQuery: a short generic English name of the ingredient as it is bought, the way the USDA food database names it, e.g. "onions raw", "chicken breast raw", "olive oil", "wheat flour white", "parmesan cheese", "rice white long-grain raw".
- Use Ingredient Groups only when the dish has distinct parts (e.g. "Dough", "Filling"); otherwise one group with name null.
- Steps: one action each, in order; ingredientKeys lists the Ingredients the step uses; timerSeconds only when the step waits for a set time (simmering, baking, resting), else null.
- description: one or two sentences that make the dish appealing, no claims about health.
- tags: lowercase, from: breakfast, lunch, dinner, dessert, snack, soup, salad, side, baking, vegetarian, vegan, gluten-free, quick, one-pot.`;

const MATCH_SYSTEM = `You match the Ingredients of a recipe to foods in a nutrition database.
For each Ingredient you get candidate foods found by a search. Pick the candidate that best describes the Ingredient as it is measured in the recipe (usually raw or dry, unprepared, without added salt), or null when no candidate is the same food.
Answer with one match per Ingredient key; fdcId must be one of that Ingredient's candidates.`;

export const productMatchSchema = z.object({
  matches: z.array(z.object({ key: z.string(), fdcId: z.number().int().nullable() })),
});

export type GeneratedCatalogRecipe = { seed: CatalogRecipeSeed; verification: CatalogVerification };

/**
 * Generates one Catalog Recipe for a dish: writes it, matches its Ingredients to Products and
 * verifies its Nutrition. The Recipe comes back with no translations and a new id.
 */
export async function generateCatalogRecipe(
  dish: Dish,
  deps: { ask: Ask; findProducts: FindProducts; products: ReadonlyMap<number, ProductRow> },
): Promise<GeneratedCatalogRecipe> {
  const recipe = await deps.ask({
    schema: generatedRecipeSchema,
    system: RECIPE_SYSTEM,
    prompt: JSON.stringify(dish),
  });
  const fdcIds = await matchProducts(recipe, deps);

  const seed: CatalogRecipeSeed = {
    id: randomUUID(),
    recipe: {
      title: recipe.title,
      description: recipe.description,
      servings: recipe.servings,
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      difficulty: recipe.difficulty,
      cuisine: dish.cuisine,
      tags: recipe.tags,
      ingredientGroups: recipe.ingredientGroups.map((group) => ({
        name: group.name,
        ingredients: group.ingredients.map(({ key, name, amount, unit, note }) => {
          const fdcId = fdcIds.get(key);
          return {
            key,
            name,
            ...(fdcId === undefined ? {} : { fdcId }),
            quantity: amount !== null && unit !== null ? { amount, unit } : null,
            note,
          };
        }),
      })),
      steps: recipe.steps,
    },
    translations: {},
  };
  return { seed, verification: verifyCatalogRecipe(seed, deps.products) };
}

/** FDC id of the Product picked for each Ingredient key; unmatched keys are left out. */
async function matchProducts(
  recipe: GeneratedRecipe,
  { ask, findProducts }: { ask: Ask; findProducts: FindProducts },
): Promise<Map<string, number>> {
  const ingredients = await Promise.all(
    recipe.ingredientGroups
      .flatMap((g) => g.ingredients)
      .map(async (i) => ({
        key: i.key,
        name: i.name,
        quantity: i.amount !== null && i.unit !== null ? `${i.amount} ${i.unit}` : null,
        candidates: i.productQuery.trim() ? await findProducts(i.productQuery) : [],
      })),
  );
  const searched = ingredients.filter((i) => i.candidates.length > 0);
  if (!searched.length) return new Map();

  const { matches } = await ask({
    schema: productMatchSchema,
    system: MATCH_SYSTEM,
    prompt: JSON.stringify({ title: recipe.title, ingredients: searched }),
  });
  const allowed = new Map(searched.map((i) => [i.key, new Set(i.candidates.map((c) => c.fdcId))]));
  return new Map(
    matches.flatMap(({ key, fdcId }) =>
      fdcId !== null && allowed.get(key)?.has(fdcId) ? [[key, fdcId] as const] : [],
    ),
  );
}

/** Candidates from the Products search (English), with their USDA FDC ids. */
export function productFinder(db: Db, limit = 8): FindProducts {
  return async (query) => {
    const found = await searchProducts(db, query, { limit });
    if (!found.length) return [];
    const rows = await db
      .select({ id: schema.products.id, fdcId: schema.products.fdcId })
      .from(schema.products)
      .where(
        inArray(
          schema.products.id,
          found.map((p) => p.id),
        ),
      );
    const fdcIds = new Map(rows.map((r) => [r.id, r.fdcId]));
    return found.flatMap((p) => {
      const fdcId = fdcIds.get(p.id);
      return fdcId == null ? [] : [{ fdcId, name: p.name, caloriesPer100g: p.caloriesPer100g }];
    });
  };
}
