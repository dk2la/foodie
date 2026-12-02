import type { Recipe } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { formatClock, linkedIngredients, sourceHost } from "./recipe-steps";

const recipe: Pick<Recipe, "servings" | "ingredientGroups"> = {
  servings: 2,
  ingredientGroups: [
    {
      id: "g1",
      name: null,
      ingredients: [
        {
          id: "a",
          name: "onion",
          productId: null,
          product: null,
          quantity: { amount: 1, unit: "pcs" },
          note: null,
        },
        { id: "b", name: "salt", productId: null, product: null, quantity: null, note: null },
      ],
    },
    {
      id: "g2",
      name: "for the sauce",
      ingredients: [
        {
          id: "c",
          name: "cream",
          productId: null,
          product: null,
          quantity: { amount: 100, unit: "ml" },
          note: null,
        },
      ],
    },
  ],
};

describe("linkedIngredients", () => {
  it("returns the Step's Ingredients in the Step's order, across groups", () => {
    const result = linkedIngredients(recipe, ["c", "a"], 2);
    expect(result.map((i) => i.name)).toEqual(["cream", "onion"]);
  });

  it("rescales quantities to the shown Servings", () => {
    const result = linkedIngredients(recipe, ["a", "b", "c"], 3);
    expect(result.map((i) => i.quantity)).toEqual([
      { amount: 1.5, unit: "pcs" },
      null,
      { amount: 150, unit: "ml" },
    ]);
  });

  it("skips ids the Recipe does not have", () => {
    expect(linkedIngredients(recipe, ["zzz", "b"], 2).map((i) => i.id)).toEqual(["b"]);
  });
});

describe("formatClock", () => {
  it("shows minutes and seconds under an hour", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(30 * 60)).toBe("30:00");
  });

  it("shows hours when the duration is an hour or longer", () => {
    expect(formatClock(3600)).toBe("1:00:00");
    expect(formatClock(48 * 3600 - 1)).toBe("47:59:59");
  });

  it("rounds a fractional remainder up so a running timer never shows 0:00 early", () => {
    expect(formatClock(0.2)).toBe("0:01");
  });

  it("never goes negative", () => {
    expect(formatClock(-5)).toBe("0:00");
  });
});

describe("sourceHost", () => {
  it("returns the host without www", () => {
    expect(sourceHost("https://www.example.com/recipes/borscht?x=1")).toBe("example.com");
  });

  it("falls back to the url when it cannot be parsed", () => {
    expect(sourceHost("not a url")).toBe("not a url");
  });
});
