import {
  type Language,
  RECIPE_LIMITS,
  type Recipe,
  recipeInputSchema,
  type ValidRecipeInput,
} from "@foodie/shared";
import { z } from "zod";
import { AiFailedError, type AiGateway } from "./ai.js";

// Recipe translation (Pro): the model sees only the Recipe's words, never its quantities,
// units, Product references or timers, and those are copied from the original unchanged.

/** Language names for prompts. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  ru: "Russian",
  fr: "French",
  es: "Spanish",
  zh: "Simplified Chinese",
  pt: "Portuguese",
  de: "German",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
};

const text = (max: number) => z.string().max(max);
const nullableText = (max: number) => text(max).nullable();

/** The words of a Recipe, in its order: what the model translates. */
const recipeTextsSchema = z.object({
  title: text(RECIPE_LIMITS.title),
  description: text(RECIPE_LIMITS.description),
  cuisine: nullableText(RECIPE_LIMITS.cuisine),
  tags: z.array(text(RECIPE_LIMITS.tag)),
  ingredientGroups: z.array(
    z.object({
      name: nullableText(RECIPE_LIMITS.ingredientName),
      ingredients: z.array(
        z.object({
          name: text(RECIPE_LIMITS.ingredientName),
          note: nullableText(RECIPE_LIMITS.ingredientNote),
        }),
      ),
    }),
  ),
  steps: z.array(z.object({ text: text(RECIPE_LIMITS.stepText) })),
});
type RecipeTexts = z.infer<typeof recipeTextsSchema>;

function textsOf(recipe: Recipe): RecipeTexts {
  return {
    title: recipe.title,
    description: recipe.description,
    cuisine: recipe.cuisine,
    tags: recipe.tags,
    ingredientGroups: recipe.ingredientGroups.map((g) => ({
      name: g.name,
      ingredients: g.ingredients.map((i) => ({ name: i.name, note: i.note })),
    })),
    steps: recipe.steps.map((s) => ({ text: s.text })),
  };
}

/**
 * Translates the Recipe into `language` and returns it as input for a new Personal Recipe:
 * the translated words with the original's quantities, units, Products, timers and Source.
 * Throws `AiFailedError` when the model's answer does not line up with the Recipe.
 */
export async function translateRecipe(
  ai: AiGateway,
  userId: string,
  recipe: Recipe,
  language: Language,
): Promise<ValidRecipeInput> {
  const original = textsOf(recipe);
  const translated = await ai.generateObject({
    userId,
    task: "recipe-translation",
    schema: recipeTextsSchema,
    system: [
      `You translate cooking recipes into ${LANGUAGE_NAMES[language]}.`,
      "You get a recipe's texts as JSON and answer with the same JSON, every text translated.",
      "Keep the structure exactly: the same keys, the same number of items in every array, in the same order, and null where the input has null.",
      "Keep numbers, temperatures and times in step texts as they are. Use natural culinary terms of the target language.",
      "Tags are short lowercase labels.",
    ].join("\n"),
    prompt: JSON.stringify(original),
  });
  return mergeTranslation(recipe, translated);
}

/** The original Recipe with the translated words in place; throws if they don't line up. */
export function mergeTranslation(recipe: Recipe, texts: RecipeTexts): ValidRecipeInput {
  const fits =
    texts.ingredientGroups.length === recipe.ingredientGroups.length &&
    texts.ingredientGroups.every(
      (g, i) => g.ingredients.length === recipe.ingredientGroups[i]?.ingredients.length,
    ) &&
    texts.steps.length === recipe.steps.length;
  if (!fits) throw new AiFailedError("The translation does not match the Recipe's structure");

  const input = recipeInputSchema.safeParse({
    title: texts.title,
    description: texts.description,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    totalMinutes: recipe.totalMinutes,
    difficulty: recipe.difficulty,
    cuisine: texts.cuisine,
    tags: texts.tags,
    source: recipe.source,
    ingredientGroups: recipe.ingredientGroups.map((group, g) => ({
      name: group.name === null ? null : (texts.ingredientGroups[g]?.name ?? null),
      ingredients: group.ingredients.map((ingredient, i) => {
        const translated = texts.ingredientGroups[g]?.ingredients[i];
        return {
          key: ingredient.id,
          name: translated?.name ?? ingredient.name,
          productId: ingredient.productId,
          quantity: ingredient.quantity,
          note: ingredient.note === null ? null : (translated?.note ?? null),
        };
      }),
    })),
    steps: recipe.steps.map((step, s) => ({
      text: texts.steps[s]?.text ?? step.text,
      timerSeconds: step.timerSeconds,
      ingredientKeys: step.ingredientIds,
    })),
  });
  if (!input.success) {
    throw new AiFailedError("The translation is not a valid Recipe", { cause: input.error });
  }
  return input.data;
}
