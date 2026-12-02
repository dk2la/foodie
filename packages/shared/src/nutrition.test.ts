import { describe, expect, it } from "vitest";
import { dailyNutrition, type NutritionIngredient, recipeNutrition } from "./nutrition.js";

// Per 100 g, rounded USDA-like values.
const oats = { caloriesPer100g: 380, proteinPer100g: 13, fatPer100g: 7, carbsPer100g: 68 };
const milk = {
  caloriesPer100g: 61,
  proteinPer100g: 3.2,
  fatPer100g: 3.3,
  carbsPer100g: 4.8,
  densityGPerMl: 1.03,
};
const egg = {
  caloriesPer100g: 143,
  proteinPer100g: 12.6,
  fatPer100g: 9.5,
  carbsPer100g: 0.7,
  pieceWeightG: 50,
};
const oliveOil = {
  caloriesPer100g: 884,
  proteinPer100g: 0,
  fatPer100g: 100,
  carbsPer100g: 0,
  densityGPerMl: 0.91,
};

describe("recipeNutrition", () => {
  it.each([
    [
      "80 g oats, 1 Serving",
      [{ quantity: { amount: 80, unit: "g" }, product: oats }],
      1,
      { calories: 304, protein: 10.4, fat: 5.6, carbs: 54.4 },
    ],
    // 15 ml × 0.91 g/ml = 13.65 g
    [
      "1 tbsp olive oil via density, 1 Serving",
      [{ quantity: { amount: 1, unit: "tbsp" }, product: oliveOil }],
      1,
      { calories: 120.666, protein: 0, fat: 13.65, carbs: 0 },
    ],
    // 100 g oats + 200 ml × 1.03 = 206 g milk + 2 × 50 g = 100 g eggs, over 2 Servings
    [
      "porridge: kg, ml and pcs over 2 Servings",
      [
        { quantity: { amount: 0.1, unit: "kg" }, product: oats },
        { quantity: { amount: 200, unit: "ml" }, product: milk },
        { quantity: { amount: 2, unit: "pcs" }, product: egg },
      ],
      2,
      { calories: 324.33, protein: 16.096, fat: 11.649, carbs: 39.294 },
    ],
  ] as const)("%s", (_, ingredients, servings, expected) => {
    const { perServing, excluded } = recipeNutrition<NutritionIngredient>(ingredients, servings);
    expectNutrition(perServing, expected);
    expect(excluded).toEqual([]);
  });

  it.each([
    [
      "without a Product",
      { name: "secret spice", quantity: { amount: 5, unit: "g" }, product: null },
      "no-product",
    ],
    ["without a quantity", { name: "salt", quantity: null, product: oats }, "no-quantity"],
    [
      "in ml when the Product has no density",
      {
        name: "milk",
        quantity: { amount: 200, unit: "ml" },
        product: { ...milk, densityGPerMl: null },
      },
      "missing-density",
    ],
    [
      "in pcs when the Product has no piece weight",
      {
        name: "egg",
        quantity: { amount: 2, unit: "pcs" },
        product: { ...egg, pieceWeightG: undefined },
      },
      "missing-piece-weight",
    ],
  ] as const)("excludes and reports an Ingredient %s", (_, ingredient, reason) => {
    const oatsLine = { name: "oats", quantity: { amount: 200, unit: "g" }, product: oats } as const;
    const { perServing, excluded } = recipeNutrition([oatsLine, ingredient], 2);
    // Only the 200 g of oats count: 2 × per-100 g values, over 2 Servings.
    expectNutrition(perServing, { calories: 380, protein: 13, fat: 7, carbs: 68 });
    expect(excluded).toEqual([{ ingredient, reason }]);
  });

  it("gives zero Nutrition when nothing can be counted", () => {
    const ingredient = { quantity: null, product: null };
    const { perServing, excluded } = recipeNutrition([ingredient], 4);
    expectNutrition(perServing, { calories: 0, protein: 0, fat: 0, carbs: 0 });
    expect(excluded).toEqual([{ ingredient, reason: "no-product" }]);
  });

  it.each([0, -1, Number.NaN])("rejects %d Servings", (servings) => {
    expect(() => recipeNutrition([], servings)).toThrow(RangeError);
  });
});

describe("dailyNutrition", () => {
  const porridge = { calories: 304, protein: 10.4, fat: 5.6, carbs: 54.4 };
  const stew = { calories: 450, protein: 30, fat: 20, carbs: 35 };

  it.each([
    ["no Planned Meals", [], { calories: 0, protein: 0, fat: 0, carbs: 0 }],
    ["one Serving of porridge", [{ perServing: porridge, servings: 1 }], porridge],
    [
      "1 porridge + 2 stew",
      [
        { perServing: porridge, servings: 1 },
        { perServing: stew, servings: 2 },
      ],
      { calories: 1204, protein: 70.4, fat: 45.6, carbs: 124.4 },
    ],
    [
      "half a Serving of stew + 1.5 porridge",
      [
        { perServing: stew, servings: 0.5 },
        { perServing: porridge, servings: 1.5 },
      ],
      { calories: 681, protein: 30.6, fat: 18.4, carbs: 99.1 },
    ],
  ] as const)("sums %s", (_, meals, expected) => {
    expectNutrition(dailyNutrition(meals), expected);
  });

  it.each([0, -2, Number.NaN])("rejects a Planned Meal with %d Servings", (servings) => {
    expect(() => dailyNutrition([{ perServing: stew, servings }])).toThrow(RangeError);
  });
});

function expectNutrition(actual: Record<string, number>, expected: Record<string, number>) {
  for (const key of Object.keys(expected)) {
    expect(actual[key], key).toBeCloseTo(expected[key] ?? Number.NaN, 6);
  }
  expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
}
