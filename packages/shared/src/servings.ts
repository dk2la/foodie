import { type Quantity, roundForCooking } from "./units.js";

/**
 * Rescales a quantity from one number of Servings to another, without rounding.
 * Use this when the result feeds more math (Nutrition, Shopping List totals).
 */
export function scaleQuantity(
  quantity: Quantity,
  fromServings: number,
  toServings: number,
): Quantity {
  assertServings(fromServings);
  assertServings(toServings);
  return { amount: (quantity.amount * toServings) / fromServings, unit: quantity.unit };
}

/**
 * Rescales every Ingredient of a Recipe to a target number of Servings and rounds the
 * quantities to cook-friendly values for display. Ingredients without a quantity
 * ("salt to taste") are returned unchanged; other fields are kept as is.
 */
export function scaleIngredients<T extends { quantity: Quantity | null }>(
  ingredients: readonly T[],
  fromServings: number,
  toServings: number,
): T[] {
  assertServings(fromServings);
  assertServings(toServings);
  return ingredients.map((ingredient) =>
    ingredient.quantity === null
      ? ingredient
      : {
          ...ingredient,
          quantity: roundForCooking(scaleQuantity(ingredient.quantity, fromServings, toServings)),
        },
  );
}

export function assertServings(servings: number): void {
  if (!Number.isFinite(servings) || servings <= 0) {
    throw new RangeError(`Servings must be a positive number, got ${servings}`);
  }
}
