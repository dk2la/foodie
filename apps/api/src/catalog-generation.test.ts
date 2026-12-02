import { createDb, importProducts, readProductSeed } from "@foodie/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Ask,
  dishPlanSchema,
  type FindProducts,
  type GeneratedRecipe,
  generateCatalogRecipe,
  generatedRecipeSchema,
  planDishes,
  productFinder,
  productMatchSchema,
} from "./catalog-generation.js";
import { productsByFdcId } from "./catalog-verification.js";
import { testDatabaseUrl } from "./test/harness.js";

const products = productsByFdcId(await readProductSeed());

const CARBONARA: GeneratedRecipe = {
  title: "Spaghetti carbonara",
  description: "Pasta with eggs, cheese and cured pork.",
  servings: 2,
  prepMinutes: 10,
  cookMinutes: 15,
  difficulty: "medium",
  tags: ["dinner"],
  ingredientGroups: [
    {
      name: null,
      ingredients: [
        {
          key: "pasta",
          name: "Spaghetti",
          amount: 200,
          unit: "g",
          note: null,
          productQuery: "pasta dry",
        },
        { key: "eggs", name: "Eggs", amount: 2, unit: "pcs", note: null, productQuery: "egg" },
        {
          key: "cheese",
          name: "Pecorino",
          amount: 40,
          unit: "g",
          note: "grated",
          productQuery: "romano cheese",
        },
        {
          key: "pepper",
          name: "Black pepper",
          amount: null,
          unit: null,
          note: "to taste",
          productQuery: "",
        },
      ],
    },
  ],
  steps: [
    { text: "Boil the spaghetti.", timerSeconds: 600, ingredientKeys: ["pasta"] },
    {
      text: "Toss with the eggs, cheese and pepper.",
      timerSeconds: null,
      ingredientKeys: ["eggs", "cheese", "pepper"],
    },
  ],
};

/** Search results by query, as the Products search would answer them. */
const SEARCH: Record<string, { fdcId: number; name: string; caloriesPer100g: number }[]> = {
  "pasta dry": [{ fdcId: 169736, name: "Pasta, dry, enriched", caloriesPer100g: 371 }],
  egg: [{ fdcId: 748967, name: "Eggs, Grade A, Large, egg whole", caloriesPer100g: 148 }],
  "romano cheese": [{ fdcId: 171249, name: "Cheese, romano", caloriesPer100g: 387 }],
};
const findProducts: FindProducts = async (query) => SEARCH[query] ?? [];

/** A fake model: answers each kind of request from the given handlers, by schema. */
function fakeModel(answers: {
  plan?: unknown;
  recipe?: unknown;
  match?: (prompt: { ingredients: { key: string; candidates: { fdcId: number }[] }[] }) => unknown;
}) {
  const prompts: { system: string; prompt: string }[] = [];
  const ask: Ask = async ({ schema, system, prompt }) => {
    prompts.push({ system, prompt });
    const kind: unknown = schema;
    const answer =
      kind === dishPlanSchema
        ? answers.plan
        : kind === generatedRecipeSchema
          ? answers.recipe
          : kind === productMatchSchema
            ? answers.match?.(JSON.parse(prompt))
            : undefined;
    return schema.parse(answer);
  };
  return { ask, prompts };
}

/** Picks the first candidate for every searched Ingredient. */
const firstCandidate: NonNullable<Parameters<typeof fakeModel>[0]["match"]> = ({
  ingredients,
}) => ({
  matches: ingredients.map((i) => ({ key: i.key, fdcId: i.candidates[0]?.fdcId ?? null })),
});

describe("planDishes", () => {
  it("drops dishes already in the catalog, repeats and extras", async () => {
    const { ask, prompts } = fakeModel({
      plan: {
        dishes: [
          { title: "Shakshuka", cuisine: "Middle Eastern" },
          { title: "Pad Thai", cuisine: "Thai" },
          { title: "pad  thai", cuisine: "Thai" },
          { title: "Borscht", cuisine: "Ukrainian" },
          { title: "Paella", cuisine: "Spanish" },
        ],
      },
    });
    const dishes = await planDishes(ask, { count: 2, existingTitles: ["shakshuka"] });
    expect(dishes).toEqual([
      { title: "Pad Thai", cuisine: "Thai" },
      { title: "Borscht", cuisine: "Ukrainian" },
    ]);
    expect(JSON.parse(prompts[0]?.prompt ?? "")).toEqual({
      count: 2,
      existingTitles: ["shakshuka"],
    });
  });
});

describe("generateCatalogRecipe", () => {
  it("writes the Recipe, matches its Ingredients to Products and verifies it", async () => {
    const { ask, prompts } = fakeModel({ recipe: CARBONARA, match: firstCandidate });
    const { seed, verification } = await generateCatalogRecipe(
      { title: "Spaghetti carbonara", cuisine: "Italian" },
      { ask, findProducts, products },
    );

    expect(seed.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(seed.translations).toEqual({});
    expect(seed.recipe.cuisine).toBe("Italian");
    expect(seed.recipe.ingredientGroups[0]?.ingredients).toEqual([
      {
        key: "pasta",
        name: "Spaghetti",
        fdcId: 169736,
        quantity: { amount: 200, unit: "g" },
        note: null,
      },
      {
        key: "eggs",
        name: "Eggs",
        fdcId: 748967,
        quantity: { amount: 2, unit: "pcs" },
        note: null,
      },
      {
        key: "cheese",
        name: "Pecorino",
        fdcId: 171249,
        quantity: { amount: 40, unit: "g" },
        note: "grated",
      },
      { key: "pepper", name: "Black pepper", quantity: null, note: "to taste" },
    ]);
    expect(verification.problems).toEqual([]);
    expect(verification.perServing?.calories).toBeGreaterThan(400);

    // The matching request shows only searched Ingredients, with their candidates.
    const match = JSON.parse(prompts[1]?.prompt ?? "");
    expect(match.ingredients.map((i: { key: string }) => i.key)).toEqual([
      "pasta",
      "eggs",
      "cheese",
    ]);
  });

  it("ignores a pick that is not among the candidates and flags the Ingredient", async () => {
    const { ask } = fakeModel({
      recipe: CARBONARA,
      match: (prompt) => ({
        matches: [
          ...(firstCandidate(prompt) as { matches: unknown[] }).matches.slice(0, 2),
          { key: "cheese", fdcId: 173468 },
        ],
      }),
    });
    const { seed, verification } = await generateCatalogRecipe(
      { title: "Spaghetti carbonara", cuisine: "Italian" },
      { ask, findProducts, products },
    );
    expect(seed.recipe.ingredientGroups[0]?.ingredients[2]).not.toHaveProperty("fdcId");
    expect(verification.problems).toEqual(['"Pecorino" is not matched to a Product']);
  });

  it("flags a Recipe with implausible Nutrition", async () => {
    const huge = structuredClone(CARBONARA);
    const pasta = huge.ingredientGroups[0]?.ingredients[0];
    if (pasta) pasta.amount = 2000;
    const { ask } = fakeModel({ recipe: huge, match: firstCandidate });
    const { verification } = await generateCatalogRecipe(
      { title: "Spaghetti carbonara", cuisine: "Italian" },
      { ask, findProducts, products },
    );
    expect(verification.problems).toEqual([
      expect.stringMatching(/kcal per serving is outside/),
      expect.stringMatching(/g per serving is outside/),
    ]);
  });

  it("fails when the model answers something that is not a Recipe", async () => {
    const { ask } = fakeModel({ recipe: { title: "Soup" } });
    await expect(
      generateCatalogRecipe({ title: "Soup", cuisine: "French" }, { ask, findProducts, products }),
    ).rejects.toThrow();
  });
});

describe.skipIf(!testDatabaseUrl)("productFinder (real Postgres)", () => {
  const db = createDb(testDatabaseUrl ?? "postgres://skipped@localhost/skipped", { max: 1 });
  afterAll(() => db.close());

  beforeAll(async () => {
    await importProducts(db, await readProductSeed());
  }, 120_000);

  it("finds candidate Products with their FDC ids, best first", async () => {
    const candidates = await productFinder(db)("onions raw");
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThanOrEqual(8);
    const [best] = candidates;
    expect(best?.name).toMatch(/onion/i);
    expect(products.get(best?.fdcId ?? 0)?.name).toBe(best?.name);
  });

  it("finds nothing for a query without words", async () => {
    expect(await productFinder(db)("--")).toEqual([]);
  });
});
