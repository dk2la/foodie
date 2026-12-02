import { describe, expect, it } from "vitest";
import { type Recipe, type RecipeInput, recipeInputSchema, recipeToInput } from "./recipe.js";

const ONION = "0b6f3c1e-8a4d-4f3a-9a52-3f1f0e9d7c11";

function validRecipe(): RecipeInput {
  return {
    title: "Fried onions",
    description: "",
    servings: 2,
    prepMinutes: 5,
    cookMinutes: 10,
    totalMinutes: null,
    difficulty: "easy",
    cuisine: null,
    tags: [],
    source: null,
    ingredientGroups: [
      {
        name: null,
        ingredients: [
          {
            key: "a",
            name: "Onion",
            productId: ONION,
            quantity: { amount: 2, unit: "pcs" },
            note: "thinly sliced",
          },
          { key: "b", name: "Salt", productId: null, quantity: null, note: "to taste" },
        ],
      },
    ],
    steps: [{ text: "Fry the onion until golden.", timerSeconds: 600, ingredientKeys: ["a", "b"] }],
  };
}

function issues(input: unknown) {
  const result = recipeInputSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("recipeInputSchema", () => {
  it("accepts a Recipe with a Product Ingredient and a free-text one", () => {
    expect(issues(validRecipe())).toEqual([]);
  });

  it("trims text and drops empty optional text to null", () => {
    const parsed = recipeInputSchema.parse({
      ...validRecipe(),
      title: "  Fried onions  ",
      cuisine: "  ",
      ingredientGroups: [
        { name: " ", ingredients: validRecipe().ingredientGroups[0]?.ingredients },
      ],
    });
    expect(parsed.title).toBe("Fried onions");
    expect(parsed.cuisine).toBeNull();
    expect(parsed.ingredientGroups[0]?.name).toBeNull();
  });

  it("requires a title, positive whole Servings and at least one Ingredient and Step", () => {
    expect(
      issues({ ...validRecipe(), title: " ", servings: 0, ingredientGroups: [], steps: [] }),
    ).toEqual(["title", "servings", "ingredientGroups", "steps"]);
    expect(issues({ ...validRecipe(), servings: 1.5 })).toEqual(["servings"]);
  });

  it("rejects a non-positive quantity and an unknown unit", () => {
    const recipe = validRecipe();
    const ingredient = recipe.ingredientGroups[0]?.ingredients[0];
    if (!ingredient) throw new Error("fixture");
    ingredient.quantity = { amount: 0, unit: "pcs" };
    expect(issues(recipe)).toEqual(["ingredientGroups.0.ingredients.0.quantity.amount"]);
    ingredient.quantity = { amount: 1, unit: "cup" as "g" };
    expect(issues(recipe)).toEqual(["ingredientGroups.0.ingredients.0.quantity.unit"]);
  });

  it("rejects a Product reference that is not an id", () => {
    const recipe = validRecipe();
    const ingredient = recipe.ingredientGroups[0]?.ingredients[0];
    if (!ingredient) throw new Error("fixture");
    ingredient.productId = "onion";
    expect(issues(recipe)).toEqual(["ingredientGroups.0.ingredients.0.productId"]);
  });

  it("rejects Steps linked to Ingredients the Recipe does not have", () => {
    const recipe = validRecipe();
    recipe.steps = [{ text: "Stir.", timerSeconds: null, ingredientKeys: ["zzz"] }];
    expect(issues(recipe)).toEqual(["steps.0.ingredientKeys.0"]);
  });

  it("rejects two Ingredients with the same key", () => {
    const recipe = validRecipe();
    const second = recipe.ingredientGroups[0]?.ingredients[1];
    if (!second) throw new Error("fixture");
    second.key = "a";
    recipe.steps = [{ text: "Stir.", timerSeconds: null, ingredientKeys: ["a"] }];
    expect(issues(recipe)).toEqual(["ingredientGroups.0.ingredients.1.key"]);
  });

  it("normalizes tags to lowercase without duplicates", () => {
    const parsed = recipeInputSchema.parse({
      ...validRecipe(),
      tags: ["Quick", " quick ", "Vegan"],
    });
    expect(parsed.tags).toEqual(["quick", "vegan"]);
  });

  it("requires the Source link to be an http(s) URL", () => {
    expect(
      issues({ ...validRecipe(), source: { url: "javascript:alert(1)", author: null } }),
    ).toEqual(["source.url"]);
    expect(
      issues({ ...validRecipe(), source: { url: "https://example.com/r/1", author: "Ann" } }),
    ).toEqual([]);
  });

  it("rejects a Step Timer that is not a positive number of seconds", () => {
    const recipe = validRecipe();
    recipe.steps = [{ text: "Rest.", timerSeconds: 0, ingredientKeys: [] }];
    expect(issues(recipe)).toEqual(["steps.0.timerSeconds"]);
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
