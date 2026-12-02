import type { Recipe, RecipeInput } from "@foodie/shared";

// Glue between text inputs and the shared RecipeInput the form edits.

type IngredientInput = RecipeInput["ingredientGroups"][number]["ingredients"][number];

/** Text field -> number: blank is null, a comma works as the decimal separator, junk is NaN. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed.replace(",", "."));
  return value;
}

export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined || Number.isNaN(value) ? "" : String(value);
}

/** "quick, vegan" -> ["quick", "vegan"]. */
export function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Steps with a removed Ingredient's links dropped, so the schema doesn't flag dangling links. */
export function withoutIngredientKey<T extends { ingredientKeys?: string[] }>(
  steps: T[],
  key: string,
): T[] {
  return steps.map((s) => ({
    ...s,
    ingredientKeys: (s.ingredientKeys ?? []).filter((k) => k !== key),
  }));
}

let counter = 0;
/** A key unique within the form, linking Steps to Ingredients until the Recipe is saved. */
function newKey(): string {
  counter += 1;
  return `i${Date.now().toString(36)}${counter}`;
}

export function emptyIngredient(): IngredientInput {
  return { key: newKey(), name: "", productId: null, quantity: null, note: null };
}

export function emptyStep(): RecipeInput["steps"][number] {
  return { text: "", timerSeconds: null, ingredientKeys: [] };
}

export function emptyRecipe(): RecipeInput {
  return {
    title: "",
    description: "",
    servings: 2,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    difficulty: null,
    cuisine: null,
    tags: [],
    source: { url: null, author: null },
    ingredientGroups: [{ name: null, ingredients: [emptyIngredient()] }],
    steps: [emptyStep()],
  };
}

/** A saved Recipe as the form's starting values; its Ingredient ids serve as keys (ADR 0019). */
export function recipeToInput(recipe: Recipe): RecipeInput {
  return {
    title: recipe.title,
    description: recipe.description,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    totalMinutes: recipe.totalMinutes,
    difficulty: recipe.difficulty,
    cuisine: recipe.cuisine,
    tags: recipe.tags,
    source: recipe.source ?? { url: null, author: null },
    ingredientGroups: recipe.ingredientGroups.map((g) => ({
      name: g.name,
      ingredients: g.ingredients.map((i) => ({
        key: i.id,
        name: i.name,
        productId: i.productId,
        quantity: i.quantity,
        note: i.note,
      })),
    })),
    steps: recipe.steps.map((s) => ({
      text: s.text,
      timerSeconds: s.timerSeconds,
      ingredientKeys: s.ingredientIds,
    })),
  };
}
