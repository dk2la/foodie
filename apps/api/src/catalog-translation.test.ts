import { describe, expect, it } from "vitest";
import type { CatalogRecipeSeed } from "./catalog.js";
import type { Ask } from "./catalog-generation.js";
import {
  type CatalogTexts,
  catalogTexts,
  languagesToTranslate,
  TRANSLATED_LANGUAGES,
  textsHash,
  translateCatalogRecipe,
  translationProblems,
} from "./catalog-translation.js";

const SEED: CatalogRecipeSeed = {
  id: "c47a1000-0000-4000-8000-0000000000ff",
  recipe: {
    title: "Lemon cake",
    description: "A soft cake.",
    servings: 8,
    prepMinutes: 15,
    cookMinutes: 40,
    difficulty: "easy",
    tags: ["baking"],
    ingredientGroups: [
      {
        name: "Cake",
        ingredients: [
          { key: "flour", name: "Flour", fdcId: 168894, quantity: { amount: 200, unit: "g" } },
          { key: "lemon", name: "Lemon", quantity: { amount: 1, unit: "pcs" }, note: "zested" },
        ],
      },
      {
        name: null,
        ingredients: [{ key: "sugar", name: "Sugar", quantity: { amount: 2, unit: "tbsp" } }],
      },
    ],
    steps: [
      { text: "Mix the flour and lemon zest.", ingredientKeys: ["flour", "lemon"] },
      { text: "Bake at 180°C for 40 minutes.", timerSeconds: 2400 },
      { text: "Dust with sugar.", ingredientKeys: ["sugar"] },
    ],
  },
  translations: {},
};

/** A fake model: answers the English words with every text prefixed "[xx] ". */
function fakeModel(edit: (texts: CatalogTexts) => CatalogTexts = (t) => t) {
  const prompts: string[] = [];
  const ask: Ask = async ({ schema, prompt }) => {
    prompts.push(prompt);
    const texts: CatalogTexts = JSON.parse(prompt);
    const tr = (s: string) => `[xx] ${s}`;
    return schema.parse(
      edit({
        title: tr(texts.title),
        description: tr(texts.description),
        ingredientGroups: texts.ingredientGroups.map((g) => ({
          name: g.name && tr(g.name),
          ingredients: g.ingredients.map((i) => ({
            key: i.key,
            name: tr(i.name),
            note: i.note && tr(i.note),
          })),
        })),
        steps: texts.steps.map(tr),
      }),
    );
  };
  return { ask, prompts };
}

describe("translateCatalogRecipe", () => {
  it("translates the words and remembers which English they came from", async () => {
    const { ask } = fakeModel();
    const translation = await translateCatalogRecipe(SEED, "fr", ask);
    expect(translation).toEqual({
      source: textsHash(catalogTexts(SEED.recipe)),
      title: "[xx] Lemon cake",
      description: "[xx] A soft cake.",
      groupNames: ["[xx] Cake", null],
      ingredients: {
        flour: { name: "[xx] Flour", note: null },
        lemon: { name: "[xx] Lemon", note: "[xx] zested" },
        sugar: { name: "[xx] Sugar", note: null },
      },
      steps: [
        "[xx] Mix the flour and lemon zest.",
        "[xx] Bake at 180°C for 40 minutes.",
        "[xx] Dust with sugar.",
      ],
    });
    expect(translationProblems(SEED, translation)).toEqual([]);
  });

  it("never shows the model quantities, units, Products or timers", async () => {
    const { ask, prompts } = fakeModel();
    await translateCatalogRecipe(SEED, "ja", ask);
    expect(prompts).toHaveLength(1);
    for (const hidden of ["200", "pcs", "tbsp", "168894", "2400", "fdcId", "quantity"]) {
      expect(prompts[0]).not.toContain(hidden);
    }
  });

  it("rejects an answer that changes a number", async () => {
    const { ask } = fakeModel((t) => ({
      ...t,
      steps: t.steps.map((s) => s.replace("180", "350")),
    }));
    await expect(translateCatalogRecipe(SEED, "de", ask)).rejects.toThrow(
      "step 2: numbers 350 40 instead of 180 40",
    );
  });

  it("rejects an answer with a step missing", async () => {
    const { ask } = fakeModel((t) => ({ ...t, steps: t.steps.slice(1) }));
    await expect(translateCatalogRecipe(SEED, "de", ask)).rejects.toThrow("2 steps instead of 3");
  });

  it("rejects an answer that drops a prep note", async () => {
    const { ask } = fakeModel((t) => ({
      ...t,
      ingredientGroups: t.ingredientGroups.map((g) => ({
        ...g,
        ingredients: g.ingredients.map((i) => ({ ...i, note: null })),
      })),
    }));
    await expect(translateCatalogRecipe(SEED, "it", ask)).rejects.toThrow(
      "lemon: note must be given",
    );
  });
});

describe("languagesToTranslate", () => {
  it("lists every language but English for an untranslated Recipe", () => {
    expect(languagesToTranslate(SEED)).toEqual(TRANSLATED_LANGUAGES);
    expect(TRANSLATED_LANGUAGES).toHaveLength(9);
  });

  it("skips up-to-date translations and redoes outdated or unmarked ones", async () => {
    const { ask } = fakeModel();
    const seed: CatalogRecipeSeed = {
      ...SEED,
      translations: {
        fr: await translateCatalogRecipe(SEED, "fr", ask),
        de: { ...(await translateCatalogRecipe(SEED, "de", ask)), source: undefined },
      },
    };
    expect(languagesToTranslate(seed, ["fr", "de", "ko"])).toEqual(["de", "ko"]);

    const edited = {
      ...seed,
      recipe: {
        ...seed.recipe,
        steps: seed.recipe.steps.map((s, i) =>
          i === 2 ? { ...s, text: "Dust with icing sugar." } : s,
        ),
      },
    };
    expect(languagesToTranslate(edited, ["fr", "de", "ko"])).toEqual(["fr", "de", "ko"]);
  });

  it("does not count a quantity change as new English", () => {
    const seed = {
      ...SEED,
      translations: { fr: { title: "x", source: textsHash(catalogTexts(SEED.recipe)) } },
    };
    const more = structuredClone(seed);
    const flour = more.recipe.ingredientGroups[0]?.ingredients[0];
    if (flour) flour.quantity = { amount: 250, unit: "g" };
    expect(languagesToTranslate(more, ["fr"])).toEqual([]);
  });
});
