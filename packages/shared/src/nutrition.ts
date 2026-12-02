import { assertServings } from "./servings.js";
import {
  type ConversionFacts,
  type ConversionFailure,
  convertQuantity,
  type Quantity,
} from "./units.js";

/** Calories (kcal), protein, fat and carbohydrates (g). */
export type Nutrition = { calories: number; protein: number; fat: number; carbs: number };

/** What a Product tells us for computing Nutrition: nutrients per 100 g plus conversion facts. */
export type ProductNutrition = ConversionFacts & {
  caloriesPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
};

/** An Ingredient as Nutrition sees it: `product` is null when no Product was matched. */
export type NutritionIngredient = {
  quantity: Quantity | null;
  product: ProductNutrition | null;
};

/** Why an Ingredient was left out of Nutrition. */
export type NutritionExclusionReason = "no-product" | "no-quantity" | ConversionFailure;

export type RecipeNutrition<T> = {
  perServing: Nutrition;
  /** Ingredients that could not be counted; the numbers are without them, not guessed. */
  excluded: { ingredient: T; reason: NutritionExclusionReason }[];
};

const ZERO: Nutrition = { calories: 0, protein: 0, fat: 0, carbs: 0 };

/**
 * Computes Nutrition per serving of a Recipe from its Ingredients and their Products.
 * Ingredients without a Product, without a quantity, or whose quantity can't be converted to
 * grams are excluded and reported. Values are not rounded.
 */
export function recipeNutrition<T extends NutritionIngredient>(
  ingredients: readonly T[],
  servings: number,
): RecipeNutrition<T> {
  assertServings(servings);
  let total = ZERO;
  const excluded: RecipeNutrition<T>["excluded"] = [];
  for (const ingredient of ingredients) {
    const { quantity, product } = ingredient;
    if (product === null) {
      excluded.push({ ingredient, reason: "no-product" });
      continue;
    }
    if (quantity === null) {
      excluded.push({ ingredient, reason: "no-quantity" });
      continue;
    }
    const grams = convertQuantity(quantity, "g", product);
    if (!grams.ok) {
      excluded.push({ ingredient, reason: grams.reason });
      continue;
    }
    const share = grams.quantity.amount / 100;
    total = add(total, {
      calories: product.caloriesPer100g * share,
      protein: product.proteinPer100g * share,
      fat: product.fatPer100g * share,
      carbs: product.carbsPer100g * share,
    });
  }
  return { perServing: times(total, 1 / servings), excluded };
}

/** A Planned Meal as Daily Nutrition sees it: its Recipe's Nutrition per serving and its Servings. */
export type NutritionMeal = { perServing: Nutrition; servings: number };

/**
 * Computes Daily Nutrition: the sum over the day's Planned Meals of Nutrition per serving times
 * that Planned Meal's Servings. Values are not rounded.
 */
export function dailyNutrition(meals: readonly NutritionMeal[]): Nutrition {
  let total = ZERO;
  for (const { perServing, servings } of meals) {
    assertServings(servings);
    total = add(total, times(perServing, servings));
  }
  return total;
}

function add(a: Nutrition, b: Nutrition): Nutrition {
  return {
    calories: a.calories + b.calories,
    protein: a.protein + b.protein,
    fat: a.fat + b.fat,
    carbs: a.carbs + b.carbs,
  };
}

function times(n: Nutrition, factor: number): Nutrition {
  return {
    calories: n.calories * factor,
    protein: n.protein * factor,
    fat: n.fat * factor,
    carbs: n.carbs * factor,
  };
}
