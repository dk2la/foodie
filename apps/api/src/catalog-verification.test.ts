import type { ProductRow } from "@foodie/db";
import { describe, expect, it } from "vitest";
import type { CatalogRecipeSeed } from "./catalog.js";
import { productsByFdcId, verifyCatalogRecipe } from "./catalog-verification.js";

function product(fdcId: number, facts: Partial<ProductRow> = {}): ProductRow {
  return {
    fdcId,
    name: `Product ${fdcId}`,
    source: "sr_legacy",
    caloriesPer100g: 100,
    proteinPer100g: 5,
    fatPer100g: 5,
    carbsPer100g: 10,
    pieceWeightG: null,
    densityGPerMl: null,
    storeSection: "other",
    pantryStaple: false,
    ...facts,
  } as ProductRow;
}

const PRODUCTS = productsByFdcId([
  product(1, { name: "Pasta, dry", caloriesPer100g: 370 }),
  product(2, { name: "Olive oil", caloriesPer100g: 884, densityGPerMl: 0.92 }),
  product(3, { name: "Onions, raw", caloriesPer100g: 40, pieceWeightG: 110 }),
  product(4, { name: "Cumin", caloriesPer100g: 375 }),
  product(5, { name: "Salt", caloriesPer100g: 0 }),
]);

type Ingredient = CatalogRecipeSeed["recipe"]["ingredientGroups"][number]["ingredients"][number];

function seed(ingredients: Ingredient[], servings = 2): CatalogRecipeSeed {
  return {
    id: "c47a1000-0000-4000-8000-000000000099",
    recipe: {
      title: "Pasta with onion",
      servings,
      ingredientGroups: [{ ingredients }],
      steps: [{ text: "Cook everything." }],
    },
    translations: {},
  };
}

const PASTA: Ingredient = {
  key: "pasta",
  name: "Spaghetti",
  fdcId: 1,
  quantity: { amount: 200, unit: "g" },
};
const OIL: Ingredient = {
  key: "oil",
  name: "Olive oil",
  fdcId: 2,
  quantity: { amount: 2, unit: "tbsp" },
};

describe("verifyCatalogRecipe", () => {
  it("passes a Recipe whose Ingredients all count and whose Nutrition is plausible", () => {
    const result = verifyCatalogRecipe(
      seed([
        PASTA,
        OIL,
        { key: "onion", name: "Onion", fdcId: 3, quantity: { amount: 1, unit: "pcs" } },
        { key: "salt", name: "Salt", fdcId: 5, note: "to taste" },
        { key: "pepper", name: "Black pepper", note: "to taste" },
        { key: "water", name: "Water", quantity: { amount: 1, unit: "l" } },
      ]),
      PRODUCTS,
    );
    expect(result.problems).toEqual([]);
    // (370 * 2 + 884 * 0.92 * 0.3 + 40 * 1.1) / 2
    expect(result.perServing?.calories).toBeCloseTo(514, 0);
    expect(result.gramsPerServing).toBeCloseTo((200 + 27.6 + 110) / 2);
  });

  it("flags a measured Ingredient without a Product", () => {
    const result = verifyCatalogRecipe(
      seed([PASTA, { key: "tuna", name: "Tuna", quantity: { amount: 150, unit: "g" } }]),
      PRODUCTS,
    );
    expect(result.problems).toEqual(['"Tuna" is not matched to a Product']);
  });

  it("flags an FDC id that is not in the Products database", () => {
    const result = verifyCatalogRecipe(
      seed([PASTA, { key: "x", name: "Mystery", fdcId: 999, quantity: { amount: 5, unit: "g" } }]),
      PRODUCTS,
    );
    expect(result.problems).toEqual([
      '"Mystery" points at FDC id 999, which is not in the Products database',
    ]);
  });

  it("flags an Ingredient that cannot be weighed, unless it is a spoonful", () => {
    const pieces = verifyCatalogRecipe(
      seed([
        PASTA,
        { key: "cumin", name: "Cumin", fdcId: 4, quantity: { amount: 2, unit: "pcs" } },
      ]),
      PRODUCTS,
    );
    expect(pieces.problems).toEqual(['"Cumin" cannot be weighed (missing-piece-weight)']);

    const spoon = verifyCatalogRecipe(
      seed([
        PASTA,
        { key: "cumin", name: "Cumin", fdcId: 4, quantity: { amount: 1, unit: "tsp" } },
      ]),
      PRODUCTS,
    );
    expect(spoon.problems).toEqual([]);

    const cupful = verifyCatalogRecipe(
      seed([
        PASTA,
        { key: "cumin", name: "Cumin", fdcId: 4, quantity: { amount: 50, unit: "ml" } },
      ]),
      PRODUCTS,
    );
    expect(cupful.problems).toEqual(['"Cumin" cannot be weighed (missing-density)']);
  });

  it("flags implausible calories and weight per serving", () => {
    const tooMuch = verifyCatalogRecipe(
      seed([{ ...PASTA, quantity: { amount: 1, unit: "kg" } }], 1),
      PRODUCTS,
    );
    expect(tooMuch.problems).toEqual(["3700 kcal per serving is outside 80–1500"]);

    const tooLittle = verifyCatalogRecipe(
      seed([{ ...PASTA, quantity: { amount: 20, unit: "g" } }], 4),
      PRODUCTS,
    );
    expect(tooLittle.problems).toEqual([
      "19 kcal per serving is outside 80–1500",
      "5 g per serving is outside 40–1000",
    ]);
  });

  it("flags an invalid Recipe without computing Nutrition", () => {
    const result = verifyCatalogRecipe(seed([PASTA], 0), PRODUCTS);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatch(/^Not a valid Recipe: servings/);
    expect(result.perServing).toBeNull();
  });
});
