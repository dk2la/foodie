import type { ProductRow } from "@foodie/db";
import {
  convertQuantity,
  type Nutrition,
  recipeInputSchema,
  recipeNutrition,
} from "@foodie/shared";
import type { CatalogRecipeSeed } from "./catalog.js";

// Deterministic checks a Catalog Recipe must pass before it is seeded (ADR 0034): every
// quantified Ingredient is matched to a Product we can weigh, and the Nutrition computed from
// the Products database is plausible for one serving.

/** Plausible Nutrition per serving: a side salad to a hearty main. */
export const KCAL_PER_SERVING = { min: 80, max: 1500 } as const;
/** Plausible weight of one serving in grams: a dip to a big bowl of soup. */
export const GRAMS_PER_SERVING = { min: 40, max: 1000 } as const;

/** Up to this volume an Ingredient that can't be weighed (a spoon of spice) is negligible. */
export const NEGLIGIBLE_ML = 15;

/** Ingredients that carry no calories and need no Product. */
const CALORIE_FREE =
  /^(?:(?:cold|hot|warm|boiling|ice|iced|tap|salted)\s+)?water$|^ice(?: cubes)?$/i;

export type CatalogVerification = {
  /** Why the Recipe must not be seeded as it is; empty when it passes. */
  problems: string[];
  /** Computed from the matched Products; null when the Recipe is not valid. */
  perServing: Nutrition | null;
  gramsPerServing: number | null;
};

/** Checks a Catalog Recipe against the Products database (Products by USDA FDC id). */
export function verifyCatalogRecipe(
  seed: CatalogRecipeSeed,
  products: ReadonlyMap<number, ProductRow>,
): CatalogVerification {
  const parsed = recipeInputSchema.safeParse(seed.recipe);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    return {
      problems: [`Not a valid Recipe: ${issues.join("; ")}`],
      perServing: null,
      gramsPerServing: null,
    };
  }

  const problems: string[] = [];
  const ingredients = seed.recipe.ingredientGroups.flatMap((g) => g.ingredients);
  const counted = ingredients.flatMap((ingredient) => {
    const { name, fdcId, quantity = null } = ingredient;
    const product = fdcId === undefined ? undefined : products.get(fdcId);
    if (fdcId !== undefined && !product) {
      problems.push(`"${name}" points at FDC id ${fdcId}, which is not in the Products database`);
      return [];
    }
    if (!product) {
      // "Salt to taste" and water may stay unmatched; anything else measured must count.
      if (quantity && !CALORIE_FREE.test(name.trim())) {
        problems.push(`"${name}" is not matched to a Product`);
      }
      return [];
    }
    return [{ name, quantity, product }];
  });

  const { servings } = parsed.data;
  const nutrition = recipeNutrition(counted, servings);
  for (const { ingredient, reason } of nutrition.excluded) {
    const ml = ingredient.quantity && convertQuantity(ingredient.quantity, "ml");
    const negligible = ml?.ok && ml.quantity.amount <= NEGLIGIBLE_ML;
    if (reason !== "no-quantity" && !negligible) {
      problems.push(`"${ingredient.name}" cannot be weighed (${reason})`);
    }
  }

  let grams = 0;
  for (const { quantity, product } of counted) {
    const inGrams = quantity && convertQuantity(quantity, "g", product);
    if (inGrams?.ok) grams += inGrams.quantity.amount;
  }
  const gramsPerServing = grams / servings;
  const { calories } = nutrition.perServing;

  if (calories < KCAL_PER_SERVING.min || calories > KCAL_PER_SERVING.max) {
    problems.push(
      `${Math.round(calories)} kcal per serving is outside ${KCAL_PER_SERVING.min}–${KCAL_PER_SERVING.max}`,
    );
  }
  if (gramsPerServing < GRAMS_PER_SERVING.min || gramsPerServing > GRAMS_PER_SERVING.max) {
    problems.push(
      `${Math.round(gramsPerServing)} g per serving is outside ${GRAMS_PER_SERVING.min}–${GRAMS_PER_SERVING.max}`,
    );
  }

  return { problems, perServing: nutrition.perServing, gramsPerServing };
}

/** Products by USDA FDC id, as verification looks them up. */
export function productsByFdcId(products: readonly ProductRow[]): Map<number, ProductRow> {
  return new Map(products.map((p) => [p.fdcId, p]));
}
