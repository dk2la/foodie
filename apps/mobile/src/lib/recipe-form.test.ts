import { type Recipe, recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  emptyIngredient,
  emptyRecipe,
  formatNumber,
  parseNumber,
  parseTags,
  recipeToInput,
  withoutIngredientKey,
} from "./recipe-form";

describe("parseNumber", () => {
  it("reads whole and decimal numbers, with a dot or a comma", () => {
    expect(parseNumber("2")).toBe(2);
    expect(parseNumber(" 0.5 ")).toBe(0.5);
    expect(parseNumber("1,25")).toBe(1.25);
  });

  it("treats a blank field as no value and junk as NaN for the schema to reject", () => {
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("  ")).toBeNull();
    expect(parseNumber("abc")).toBeNaN();
  });
});

describe("formatNumber", () => {
  it("shows no value as an empty field", () => {
    expect(formatNumber(null)).toBe("");
    expect(formatNumber(undefined)).toBe("");
    expect(formatNumber(1.5)).toBe("1.5");
  });
});

describe("parseTags", () => {
  it("splits on commas and drops blanks", () => {
    expect(parseTags("quick, vegan,, ")).toEqual(["quick", "vegan"]);
    expect(parseTags("")).toEqual([]);
  });
});

describe("withoutIngredientKey", () => {
  it("unlinks a removed Ingredient from every Step", () => {
    const steps = [
      { text: "a", ingredientKeys: ["x", "y"] },
      { text: "b", ingredientKeys: ["y"] },
    ];
    expect(withoutIngredientKey(steps, "y")).toEqual([
      { text: "a", ingredientKeys: ["x"] },
      { text: "b", ingredientKeys: [] },
    ]);
  });
});

describe("emptyRecipe", () => {
  it("starts with one Ingredient and one Step that the user must fill in", () => {
    const result = recipeInputSchema.safeParse(emptyRecipe());
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(["title", "ingredientGroups.0.ingredients.0.name", "steps.0.text"]);
  });

  it("gives each new Ingredient its own key", () => {
    expect(emptyIngredient().key).not.toBe(emptyIngredient().key);
  });
});

describe("recipeToInput", () => {
  const saved: Recipe = {
    id: "r1",
    title: "Fried onions",
    description: "",
    servings: 2,
    prepMinutes: 5,
    cookMinutes: null,
    totalMinutes: null,
    difficulty: "easy",
    cuisine: null,
    tags: ["quick"],
    source: null,
    ingredientGroups: [
      {
        id: "g1",
        name: null,
        ingredients: [
          {
            id: "a",
            name: "Onion",
            productId: "00000000-0000-4000-8000-000000000001",
            product: null,
            quantity: { amount: 2, unit: "pcs" },
            note: "sliced",
          },
          { id: "b", name: "Salt", productId: null, product: null, quantity: null, note: null },
        ],
      },
    ],
    steps: [{ id: "s1", text: "Fry.", timerSeconds: 600, ingredientIds: ["a", "b"] }],
    photo: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("fills the form with the Recipe, using Ingredient ids as keys", () => {
    const input = recipeToInput(saved);
    expect(input).toEqual({
      title: "Fried onions",
      description: "",
      servings: 2,
      prepMinutes: 5,
      cookMinutes: null,
      totalMinutes: null,
      difficulty: "easy",
      cuisine: null,
      tags: ["quick"],
      source: { url: null, author: null },
      ingredientGroups: [
        {
          name: null,
          ingredients: [
            {
              key: "a",
              name: "Onion",
              productId: "00000000-0000-4000-8000-000000000001",
              quantity: { amount: 2, unit: "pcs" },
              note: "sliced",
            },
            { key: "b", name: "Salt", productId: null, quantity: null, note: null },
          ],
        },
      ],
      steps: [{ text: "Fry.", timerSeconds: 600, ingredientKeys: ["a", "b"] }],
    });
    expect(recipeInputSchema.safeParse(input).success).toBe(true);
  });
});
