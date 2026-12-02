import { z } from "zod";
import type { ProductNutrition } from "./nutrition.js";
import { type Quantity, UNITS } from "./units.js";

// The Recipe a user writes: the one schema the form and the API both validate with.

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const RECIPE_LIMITS = {
  title: 200,
  description: 2000,
  cuisine: 50,
  tag: 40,
  tags: 20,
  ingredientName: 200,
  ingredientNote: 200,
  ingredientGroups: 20,
  ingredientsPerGroup: 100,
  steps: 100,
  stepText: 2000,
  servings: 100,
  /** A week: long enough for curing or proving dough. */
  minutes: 7 * 24 * 60,
  /** 48 hours: long enough for a marinade. */
  timerSeconds: 48 * 60 * 60,
  amount: 100_000,
} as const;

const requiredText = (max: number) => z.string().trim().min(1).max(max);

/** Optional text: blank becomes null, so "" and null mean the same. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((s) => (s ? s : null));

const minutes = z.number().int().min(0).max(RECIPE_LIMITS.minutes).nullable().default(null);

export const quantitySchema = z.object({
  amount: z.number().positive().max(RECIPE_LIMITS.amount),
  unit: z.enum(UNITS),
});

export const ingredientInputSchema = z.object({
  /** Identifies the Ingredient within this input so Steps can link to it. */
  key: z.string().min(1).max(64),
  /** What the user sees, e.g. "yellow onion"; kept even when a Product is matched. */
  name: requiredText(RECIPE_LIMITS.ingredientName),
  /** The matched Product, or null for an Ingredient kept as free text (ADR 0005). */
  productId: z.uuid().nullable().default(null),
  /** Null for "salt to taste". */
  quantity: quantitySchema.nullable().default(null),
  /** Prep note, e.g. "finely chopped". */
  note: optionalText(RECIPE_LIMITS.ingredientNote),
});

export const ingredientGroupInputSchema = z.object({
  /** Null for the unnamed group of a Recipe that has only one. */
  name: optionalText(RECIPE_LIMITS.ingredientName),
  ingredients: z.array(ingredientInputSchema).min(1).max(RECIPE_LIMITS.ingredientsPerGroup),
});

export const stepInputSchema = z.object({
  text: requiredText(RECIPE_LIMITS.stepText),
  /** Step Timer duration. */
  timerSeconds: z
    .number()
    .int()
    .positive()
    .max(RECIPE_LIMITS.timerSeconds)
    .nullable()
    .default(null),
  /** Keys of the Ingredients this Step uses. */
  ingredientKeys: z.array(z.string()).default([]),
});

export const sourceSchema = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .nullable()
    .default(null),
  author: optionalText(200),
});

export const recipeInputSchema = z
  .object({
    title: requiredText(RECIPE_LIMITS.title),
    description: z.string().trim().max(RECIPE_LIMITS.description).default(""),
    servings: z.number().int().min(1).max(RECIPE_LIMITS.servings),
    prepMinutes: minutes,
    cookMinutes: minutes,
    totalMinutes: minutes,
    difficulty: z.enum(DIFFICULTIES).nullable().default(null),
    cuisine: optionalText(RECIPE_LIMITS.cuisine),
    tags: z
      .array(z.string().trim().toLowerCase().min(1).max(RECIPE_LIMITS.tag))
      .max(RECIPE_LIMITS.tags)
      .default([])
      .transform((tags) => [...new Set(tags)]),
    source: sourceSchema.nullable().default(null),
    ingredientGroups: z
      .array(ingredientGroupInputSchema)
      .min(1)
      .max(RECIPE_LIMITS.ingredientGroups),
    steps: z.array(stepInputSchema).min(1).max(RECIPE_LIMITS.steps),
  })
  .superRefine((recipe, ctx) => {
    const keys = new Set<string>();
    recipe.ingredientGroups.forEach((group, g) => {
      group.ingredients.forEach((ingredient, i) => {
        if (keys.has(ingredient.key)) {
          ctx.addIssue({
            code: "custom",
            message: "Duplicate Ingredient key",
            path: ["ingredientGroups", g, "ingredients", i, "key"],
          });
        }
        keys.add(ingredient.key);
      });
    });
    recipe.steps.forEach((step, s) => {
      step.ingredientKeys.forEach((key, k) => {
        if (!keys.has(key)) {
          ctx.addIssue({
            code: "custom",
            message: "The Step links an Ingredient the Recipe does not have",
            path: ["steps", s, "ingredientKeys", k],
          });
        }
      });
    });
  });

/** What a client sends to create a Personal Recipe; optional fields may be left out. */
export type RecipeInput = z.input<typeof recipeInputSchema>;
/** A validated RecipeInput: text trimmed, blanks null, defaults filled in. */
export type ValidRecipeInput = z.output<typeof recipeInputSchema>;

/**
 * The matched Product of a saved Ingredient: its name in the UI language (English when not
 * translated) and the facts the device needs to compute Nutrition and convert units.
 */
export type RecipeProduct = ProductNutrition & {
  id: string;
  name: string;
  pieceWeightG: number | null;
  densityGPerMl: number | null;
};

/** A saved Recipe as the API returns it. Ids replace the input's Ingredient keys. */
export type Recipe = {
  id: string;
  title: string;
  description: string;
  servings: number;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  difficulty: Difficulty | null;
  cuisine: string | null;
  tags: string[];
  source: { url: string | null; author: string | null } | null;
  ingredientGroups: {
    id: string;
    name: string | null;
    ingredients: {
      id: string;
      name: string;
      productId: string | null;
      /** Null for an unmatched Ingredient (or a Product since deleted). */
      product: RecipeProduct | null;
      quantity: Quantity | null;
      note: string | null;
    }[];
  }[];
  steps: { id: string; text: string; timerSeconds: number | null; ingredientIds: string[] }[];
  photo: RecipePhoto | null;
  createdAt: string;
  updatedAt: string;
};

/** A Recipe's photo as public URLs of its two sizes: `small` for lists, `large` for the card. */
export type RecipePhoto = { small: string; large: string };

/** A line in a list of recipes. */
export type RecipeSummary = Pick<
  Recipe,
  | "id"
  | "title"
  | "servings"
  | "prepMinutes"
  | "cookMinutes"
  | "totalMinutes"
  | "photo"
  | "createdAt"
>;

/**
 * A saved Recipe as input again (the edit form's starting values, a Fork's copy); its
 * Ingredient ids serve as keys (ADR 0019).
 */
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
