import { createHash } from "node:crypto";
import { LANGUAGES, type Language } from "@foodie/shared";
import { z } from "zod";
import type { CatalogRecipeSeed, CatalogTranslationSeed } from "./catalog.js";
import type { Ask } from "./catalog-generation.js";
import { LANGUAGE_NAMES } from "./recipe-translation.js";

// Translating Catalog Recipes offline (ADR 0043): the model sees only the Recipe's words, never
// its quantities, units, Products or timers, which stay in the English Recipe and are shared by
// every language. Each translation remembers a hash of the English it was made from, so a re-run
// only translates what is missing or outdated.

/** The languages a Catalog Recipe is translated into: every UI language but English. */
export const TRANSLATED_LANGUAGES = LANGUAGES.filter(
  (l): l is Exclude<Language, "en"> => l !== "en",
);
export type TranslatedLanguage = (typeof TRANSLATED_LANGUAGES)[number];

/** The words of a Catalog Recipe, in order: what is translated. */
export const catalogTextsSchema = z.object({
  title: z.string(),
  description: z.string(),
  ingredientGroups: z.array(
    z.object({
      name: z.string().nullable(),
      ingredients: z.array(
        z.object({ key: z.string(), name: z.string(), note: z.string().nullable() }),
      ),
    }),
  ),
  steps: z.array(z.string()),
});
export type CatalogTexts = z.infer<typeof catalogTextsSchema>;

/** The English words of a Catalog Recipe. */
export function catalogTexts(recipe: CatalogRecipeSeed["recipe"]): CatalogTexts {
  return {
    title: recipe.title,
    description: recipe.description ?? "",
    ingredientGroups: recipe.ingredientGroups.map((g) => ({
      name: g.name ?? null,
      ingredients: g.ingredients.map((i) => ({ key: i.key, name: i.name, note: i.note ?? null })),
    })),
    steps: recipe.steps.map((s) => s.text),
  };
}

/**
 * A short hash of English words. Ingredient keys are left out: the database does not keep them,
 * and the seed loader compares this hash with a Recipe's rows (`addCatalogRecipes`).
 */
export function textsHash(texts: CatalogTexts): string {
  const words = [
    texts.title,
    texts.description,
    texts.ingredientGroups.map((g) => [g.name, g.ingredients.map((i) => [i.name, i.note])]),
    texts.steps,
  ];
  return createHash("sha256").update(JSON.stringify(words)).digest("hex").slice(0, 16);
}

/** Languages the seed has no translation for, or one made from different English. */
export function languagesToTranslate(
  seed: CatalogRecipeSeed,
  languages: readonly TranslatedLanguage[] = TRANSLATED_LANGUAGES,
): TranslatedLanguage[] {
  const hash = textsHash(catalogTexts(seed.recipe));
  return languages.filter((l) => seed.translations[l]?.source !== hash);
}

/** A translation's words in the shape of `catalogTexts`, English keys included. */
function translatedTexts(seed: CatalogRecipeSeed, t: CatalogTranslationSeed): CatalogTexts {
  return {
    title: t.title,
    description: t.description ?? "",
    ingredientGroups: seed.recipe.ingredientGroups.map((g, position) => ({
      name: t.groupNames?.[position] ?? null,
      ingredients: g.ingredients.map((i) => ({
        key: i.key,
        name: t.ingredients?.[i.key]?.name ?? "",
        note: t.ingredients?.[i.key]?.note ?? null,
      })),
    })),
    steps: t.steps ?? [],
  };
}

/**
 * What is wrong with a translation of the seed: parts missing or extra, and numbers that differ
 * from the English (a translation must never change a quantity, size, time or temperature).
 * Empty when the translation can be seeded.
 */
export function translationProblems(seed: CatalogRecipeSeed, t: CatalogTranslationSeed): string[] {
  const english = catalogTexts(seed.recipe);
  const translated = translatedTexts(seed, t);
  const problems: string[] = [];
  const pairs: [string, string, string][] = [
    ["title", english.title, translated.title],
    ["description", english.description, translated.description],
  ];

  if ((t.groupNames?.length ?? 0) > english.ingredientGroups.length) {
    problems.push("more group names than Ingredient Groups");
  }
  const keys = english.ingredientGroups.flatMap((g) => g.ingredients.map((i) => i.key));
  const extra = Object.keys(t.ingredients ?? {}).filter((k) => !keys.includes(k));
  if (extra.length) problems.push(`unknown Ingredients: ${extra.join(", ")}`);
  english.ingredientGroups.forEach((group, g) => {
    const tGroup = translated.ingredientGroups[g];
    if ((group.name === null) !== (tGroup?.name == null)) {
      problems.push(`group ${g + 1}: name must be ${group.name === null ? "null" : "given"}`);
    } else if (group.name !== null) {
      pairs.push([`group ${g + 1}`, group.name, tGroup?.name ?? ""]);
    }
    group.ingredients.forEach((ingredient, i) => {
      const tIngredient = tGroup?.ingredients[i];
      pairs.push([ingredient.key, ingredient.name, tIngredient?.name ?? ""]);
      if ((ingredient.note === null) !== (tIngredient?.note == null)) {
        problems.push(
          `${ingredient.key}: note must be ${ingredient.note === null ? "null" : "given"}`,
        );
      } else if (ingredient.note !== null) {
        pairs.push([`${ingredient.key} note`, ingredient.note, tIngredient?.note ?? ""]);
      }
    });
  });
  if (translated.steps.length !== english.steps.length) {
    problems.push(`${translated.steps.length} steps instead of ${english.steps.length}`);
  } else {
    english.steps.forEach((text, s) => {
      pairs.push([`step ${s + 1}`, text, translated.steps[s] ?? ""]);
    });
  }

  for (const [part, source, text] of pairs) {
    if (!text.trim()) problems.push(`${part}: empty`);
    else if (numbersIn(source) !== numbersIn(text)) {
      problems.push(
        `${part}: numbers ${numbersIn(text) || "none"} instead of ${numbersIn(source)}`,
      );
    }
  }
  return problems;
}

/** The numbers written in digits in a text, sorted, as one comparable string. */
function numbersIn(text: string): string {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? [])
    .map((n) => n.replace(",", "."))
    .sort()
    .join(" ");
}

const SYSTEM = (language: TranslatedLanguage) =>
  `You translate the recipes of a cooking app's catalog from English into ${LANGUAGE_NAMES[language]}, for home cooks.
You get a recipe's words as JSON and answer with the same JSON, every text translated so it reads like a well-edited native cookbook.

Rules:
- Keep the structure exactly: the same keys, the same number of items in every array, in the same order, and null where the input has null. Translate each step on its own; never merge or split steps.
- Every number written in digits stays in digits, unchanged (sizes, times, temperatures in °C). Do not add numbers or spell them out.
- Translate only what is there: add no quantities, units, ingredients or advice.
- Dish titles: the established name of the dish in the target language, if there is one.
- Ingredient names: the common grocery name in the target language. Notes: short preparation notes.
- Steps: short imperative instructions in the register usual for recipes in the target language, consistently.
- description: one or two appealing sentences; no health claims.`;

/**
 * Translates a Catalog Recipe into `language` with the model. Throws when the answer does not
 * line up with the Recipe or changes a number, so nothing wrong is ever written to the catalog.
 */
export async function translateCatalogRecipe(
  seed: CatalogRecipeSeed,
  language: TranslatedLanguage,
  ask: Ask,
): Promise<CatalogTranslationSeed> {
  const english = catalogTexts(seed.recipe);
  const answer = await ask({
    schema: catalogTextsSchema,
    system: SYSTEM(language),
    prompt: JSON.stringify(english),
  });
  const ingredients = answer.ingredientGroups.flatMap((g) => g.ingredients);
  const translation: CatalogTranslationSeed = {
    source: textsHash(english),
    title: answer.title,
    description: answer.description,
    groupNames: english.ingredientGroups.map((g, position) =>
      g.name === null ? null : (answer.ingredientGroups[position]?.name ?? null),
    ),
    ingredients: Object.fromEntries(
      english.ingredientGroups
        .flatMap((g) => g.ingredients)
        .map((i) => {
          const found = ingredients.find((a) => a.key === i.key);
          return [
            i.key,
            { name: found?.name ?? "", note: i.note === null ? null : (found?.note ?? null) },
          ];
        }),
    ),
    steps: answer.steps,
  };
  const problems = translationProblems(seed, translation);
  if (problems.length) throw new Error(`${language}: ${problems.join("; ")}`);
  return translation;
}
