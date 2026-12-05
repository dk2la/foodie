import {
  type Nutrition,
  type NutritionExclusionReason,
  RECIPE_LIMITS,
  type Recipe,
  recipeNutrition,
  scaleIngredients,
} from "@foodie/shared";

type CardRecipe = Pick<Recipe, "servings" | "ingredientGroups">;

/**
 * The Recipe's Ingredient Groups with every quantity rescaled to `servings` and rounded for
 * cooking. Runs on the device, so changing Servings works offline.
 */
export function ingredientsFor(recipe: CardRecipe, servings: number): Recipe["ingredientGroups"] {
  if (servings === recipe.servings) return recipe.ingredientGroups;
  return recipe.ingredientGroups.map((group) => ({
    ...group,
    ingredients: scaleIngredients(group.ingredients, recipe.servings, servings),
  }));
}

/**
 * Nutrition per serving from the shared calculation, plus the ids of the Ingredients it had to
 * leave out (unmatched, no quantity, or not convertible to grams) and why.
 */
export function nutritionOf(recipe: CardRecipe): {
  perServing: Nutrition;
  excluded: Map<string, NutritionExclusionReason>;
} {
  const ingredients = recipe.ingredientGroups.flatMap((g) => g.ingredients);
  const { perServing, excluded } = recipeNutrition(ingredients, recipe.servings);
  return {
    perServing,
    excluded: new Map(excluded.map(({ ingredient, reason }) => [ingredient.id, reason])),
  };
}

/** Servings the control allows: a whole number from 1 to the Recipe limit. */
export function clampServings(servings: number): number {
  return Math.min(Math.max(Math.round(servings), 1), RECIPE_LIMITS.servings);
}

/** How long a Recipe takes: its total time, else prep plus cook time, else null. */
export function minutesOf(
  recipe: Pick<Recipe, "prepMinutes" | "cookMinutes" | "totalMinutes">,
): number | null {
  if (recipe.totalMinutes !== null) return recipe.totalMinutes;
  if (recipe.prepMinutes === null && recipe.cookMinutes === null) return null;
  return (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0);
}

export type Ingredient = Recipe["ingredientGroups"][number]["ingredients"][number];

/** What the user sees for an Ingredient: its Product in the UI language, else the typed name. */
export function ingredientName(ingredient: Pick<Ingredient, "name" | "product">): string {
  return ingredient.product?.name ?? ingredient.name;
}

/** The translation key explaining why an Ingredient is left out of Nutrition. */
export function exclusionKey(reason: NutritionExclusionReason) {
  switch (reason) {
    case "no-product":
      return "recipeCard.noProduct" as const;
    case "no-quantity":
      return "recipeCard.noQuantity" as const;
    default:
      return "recipeCard.noConversion" as const;
  }
}

/** An Ingredient amount in the UI language's number format, e.g. "1,5" in Russian. */
export function formatAmount(amount: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 2, useGrouping: false }).format(
    amount,
  );
}
