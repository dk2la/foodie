import type { Recipe, RecipeProduct } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  clampServings,
  formatAmount,
  ingredientName,
  ingredientsFor,
  minutesOf,
  nutritionOf,
} from "./recipe-card";

describe("minutesOf", () => {
  it("prefers the total time", () => {
    expect(minutesOf({ prepMinutes: 5, cookMinutes: 10, totalMinutes: 60 })).toBe(60);
  });

  it("adds prep and cook time when there is no total", () => {
    expect(minutesOf({ prepMinutes: 5, cookMinutes: null, totalMinutes: null })).toBe(5);
    expect(minutesOf({ prepMinutes: 5, cookMinutes: 10, totalMinutes: null })).toBe(15);
  });

  it("is null when no time is known", () => {
    expect(minutesOf({ prepMinutes: null, cookMinutes: null, totalMinutes: null })).toBeNull();
  });
});

const onion: RecipeProduct = {
  id: "p-onion",
  name: "Onion",
  caloriesPer100g: 40,
  proteinPer100g: 1,
  fatPer100g: 0,
  carbsPer100g: 9,
  pieceWeightG: 150,
  densityGPerMl: null,
};
const oil: RecipeProduct = {
  id: "p-oil",
  name: "Olive oil",
  caloriesPer100g: 900,
  proteinPer100g: 0,
  fatPer100g: 100,
  carbsPer100g: 0,
  pieceWeightG: null,
  densityGPerMl: null,
};

type Ingredient = Recipe["ingredientGroups"][number]["ingredients"][number];

function ingredient(id: string, product: RecipeProduct | null, quantity: Ingredient["quantity"]) {
  return { id, name: id, productId: product?.id ?? null, product, quantity, note: null };
}

const recipe: Pick<Recipe, "servings" | "ingredientGroups"> = {
  servings: 2,
  ingredientGroups: [
    {
      id: "g1",
      name: null,
      ingredients: [
        ingredient("onion", onion, { amount: 2, unit: "pcs" }),
        ingredient("salt", null, null),
      ],
    },
    {
      id: "g2",
      name: "For the dressing",
      ingredients: [
        ingredient("oil", oil, { amount: 2, unit: "tbsp" }),
        ingredient("mystery", null, { amount: 100, unit: "g" }),
      ],
    },
  ],
};

describe("ingredientsFor", () => {
  it("keeps the Ingredient Groups as they are at the Recipe's Servings", () => {
    expect(ingredientsFor(recipe, 2)).toEqual(recipe.ingredientGroups);
  });

  it("rescales every quantity in every group, rounded for cooking", () => {
    const groups = ingredientsFor(recipe, 3);
    expect(groups.map((g) => g.name)).toEqual([null, "For the dressing"]);
    expect(groups[0]?.ingredients.map((i) => i.quantity)).toEqual([
      { amount: 3, unit: "pcs" },
      null,
    ]);
    expect(groups[1]?.ingredients.map((i) => i.quantity)).toEqual([
      { amount: 3, unit: "tbsp" },
      { amount: 150, unit: "g" },
    ]);
  });
});

describe("nutritionOf", () => {
  it("computes Nutrition per serving from the Ingredients that can be counted", () => {
    // 2 onions = 300 g -> 120 kcal, 3 g protein, 27 g carbs; over 2 Servings.
    const { perServing } = nutritionOf(recipe);
    expect(perServing).toEqual({ calories: 60, protein: 1.5, fat: 0, carbs: 13.5 });
  });

  it("reports which Ingredients were left out and why", () => {
    const { excluded } = nutritionOf(recipe);
    expect(Object.fromEntries(excluded)).toEqual({
      salt: "no-product",
      oil: "missing-density",
      mystery: "no-product",
    });
  });
});

describe("ingredientName", () => {
  it("names a matched Ingredient by its Product, an unmatched one by what the user typed", () => {
    expect(ingredientName({ name: "yellow onion", product: { ...onion, name: "Лук" } })).toBe(
      "Лук",
    );
    expect(ingredientName({ name: "mystery", product: null })).toBe("mystery");
  });
});

describe("clampServings", () => {
  it("keeps Servings a whole number from 1 to the Recipe limit", () => {
    expect(clampServings(0)).toBe(1);
    expect(clampServings(4)).toBe(4);
    expect(clampServings(1000)).toBe(100);
  });
});

describe("formatAmount", () => {
  it("writes cook-friendly amounts in the UI language", () => {
    expect(formatAmount(1.5, "en")).toBe("1.5");
    expect(formatAmount(1.5, "ru")).toBe("1,5");
    expect(formatAmount(0.33, "en")).toBe("0.33");
    expect(formatAmount(1500, "en")).toBe("1500");
  });
});
