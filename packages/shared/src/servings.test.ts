import { describe, expect, it } from "vitest";
import { scaleIngredients, scaleQuantity } from "./servings.js";

describe("scaleIngredients", () => {
  it.each([
    ["doubles", 2, 4, { amount: 200, unit: "g" }, { amount: 400, unit: "g" }],
    ["halves", 4, 2, { amount: 1, unit: "pcs" }, { amount: 0.5, unit: "pcs" }],
    ["keeps", 3, 3, { amount: 1.5, unit: "tbsp" }, { amount: 1.5, unit: "tbsp" }],
    ["rounds a third of", 3, 1, { amount: 200, unit: "g" }, { amount: 67, unit: "g" }],
    ["rounds a third of", 3, 1, { amount: 2, unit: "tsp" }, { amount: 0.75, unit: "tsp" }],
    ["rounds a third of", 3, 1, { amount: 4, unit: "pcs" }, { amount: 1.5, unit: "pcs" }],
    ["rounds 4/6 of", 6, 4, { amount: 0.5, unit: "kg" }, { amount: 0.35, unit: "kg" }],
    ["rounds 6/4 of", 4, 6, { amount: 750, unit: "ml" }, { amount: 1130, unit: "ml" }],
    ["never zeroes 1/8 of", 8, 1, { amount: 1, unit: "tsp" }, { amount: 0.25, unit: "tsp" }],
  ] as const)("%s %d → %d Servings: %o → %o", (_, from, to, quantity, expected) => {
    const [scaled] = scaleIngredients([{ productId: "p1", quantity }], from, to);
    expect(scaled).toEqual({ productId: "p1", quantity: expected });
  });

  it("rescales every Ingredient and leaves ones without a quantity alone", () => {
    const ingredients = [
      { name: "flour", quantity: { amount: 300, unit: "g" } as const },
      { name: "salt", quantity: null },
      { name: "eggs", quantity: { amount: 3, unit: "pcs" } as const },
    ];
    expect(scaleIngredients(ingredients, 3, 2)).toEqual([
      { name: "flour", quantity: { amount: 200, unit: "g" } },
      { name: "salt", quantity: null },
      { name: "eggs", quantity: { amount: 2, unit: "pcs" } },
    ]);
  });

  it.each([
    [0, 2],
    [2, 0],
    [-1, 2],
    [2, Number.NaN],
  ])("rejects %d → %d Servings", (from, to) => {
    expect(() => scaleIngredients([], from, to)).toThrow(RangeError);
  });
});

describe("scaleQuantity", () => {
  it.each([
    [3, 1, { amount: 200, unit: "g" }, 66.667],
    [4, 6, { amount: 750, unit: "ml" }, 1125],
    [2, 5, { amount: 1, unit: "pcs" }, 2.5],
  ] as const)("scales %d → %d Servings without rounding: %o → %d", (from, to, quantity, amount) => {
    const scaled = scaleQuantity(quantity, from, to);
    expect(scaled.unit).toBe(quantity.unit);
    expect(scaled.amount).toBeCloseTo(amount, 3);
  });
});
