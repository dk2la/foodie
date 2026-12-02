import { importProductNames, importProducts, readProductNames, readProductSeed } from "@foodie/db";
import type { Recipe } from "@foodie/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { addCatalogRecipes } from "./catalog.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

/** The four hand-written Recipes the catalog starts with; generated ones follow them. */
const FULL_SEED = (await readCatalogSeed()).slice(0, 4);
/** The same, seeded first without French, Japanese and Korean, to see English as fallback. */
const CATALOG_SEED = FULL_SEED.map(({ translations: { fr, ja, ko, ...rest }, ...seed }) => ({
  ...seed,
  translations: rest,
}));

const SHAKSHUKA = "c47a1000-0000-4000-8000-000000000001";
const OATS = "c47a1000-0000-4000-8000-000000000002";

describe.skipIf(!testDatabaseUrl)("Catalog Recipes (real Postgres)", () => {
  let token: string;

  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
    await addCatalogRecipes(api.db, CATALOG_SEED);
    token = await api.signInAsGuest();
  }, 120_000);

  async function page(query: { offset?: string; limit?: string }, language = "en") {
    const res = await api
      .clientFor(token)
      .catalog.$get({ query }, { headers: { "Accept-Language": language } });
    expect(res.status).toBe(200);
    return res.json();
  }

  async function catalogRecipe(id: string, language = "en"): Promise<Recipe> {
    const res = await api
      .clientFor(token)
      .catalog[":id"].$get({ param: { id } }, { headers: { "Accept-Language": language } });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("unreachable");
    return res.json();
  }

  it("adding the seed again changes nothing", async () => {
    expect(await addCatalogRecipes(api.db, CATALOG_SEED)).toBe(0);
    expect((await page({ limit: "50" })).recipes).toHaveLength(CATALOG_SEED.length);
  });

  it("lists the Catalog in pages", async () => {
    const first = await page({ limit: "3" });
    expect(first.recipes).toHaveLength(3);
    expect(first.nextOffset).toBe(3);

    const second = await page({ offset: "3", limit: "3" });
    expect(second.recipes).toHaveLength(CATALOG_SEED.length - 3);
    expect(second.nextOffset).toBeNull();

    const ids = [...first.recipes, ...second.recipes].map((r) => r.id);
    expect(new Set(ids).size).toBe(CATALOG_SEED.length);
  });

  it("titles the list in the UI language, falling back to English", async () => {
    const titles = async (language: string) =>
      (await page({ limit: "50" }, language)).recipes.map((r) => r.title);
    expect(await titles("ru")).toContain("Шакшука");
    expect(await titles("ru")).toContain("Ленивая овсянка с бананом");
    // No French translation seeded yet.
    expect(await titles("fr")).toContain("Overnight oats with banana");
  });

  it("opens a Catalog Recipe as a Recipe in the UI language", async () => {
    const recipe = await catalogRecipe(OATS, "ru");

    expect(recipe.title).toBe("Ленивая овсянка с бананом");
    expect(recipe.ingredientGroups.map((g) => g.name)).toEqual([null, "Для подачи"]);
    const banana = recipe.ingredientGroups[1]?.ingredients[0];
    expect(banana).toMatchObject({ name: "Банан", note: "нарезать" });
    expect(banana?.product).not.toBeNull();
    expect(recipe.steps[0]?.text).toBe("Смешайте хлопья, молоко и корицу в банке.");
    expect(recipe.steps[1]?.timerSeconds).toBe(8 * 60 * 60);
    // Step links survive: the first Step uses the oats, milk and cinnamon.
    const firstGroup = recipe.ingredientGroups[0]?.ingredients.map((i) => i.id);
    expect(recipe.steps[0]?.ingredientIds).toEqual(firstGroup);
  });

  it("shows English when the language has no translation", async () => {
    const recipe = await catalogRecipe(SHAKSHUKA, "ja");
    expect(recipe.title).toBe("Shakshuka");
    expect(recipe.steps[0]?.text).toBe(
      "Warm the oil in a frying pan and cook the onion until soft.",
    );
    expect(recipe.ingredientGroups[0]?.ingredients[1]).toMatchObject({
      name: "Onion",
      note: "finely chopped",
    });
  });

  it("matches seed Ingredients to Products and leaves the rest unmatched", async () => {
    const recipe = await catalogRecipe("c47a1000-0000-4000-8000-000000000003");
    const water = recipe.ingredientGroups[0]?.ingredients.find((i) => i.name === "Water");
    const lentils = recipe.ingredientGroups[0]?.ingredients.find((i) => i.name === "Red lentils");
    expect(water?.productId).toBeNull();
    expect(lentils?.productId).not.toBeNull();
  });

  it("cannot be read, changed or deleted as a Personal Recipe", async () => {
    const client = api.clientFor(token);
    const before = await catalogRecipe(SHAKSHUKA);

    const list = await (await client.recipes.$get()).json();
    expect(list.recipes.map((r) => r.id)).not.toContain(SHAKSHUKA);
    expect((await client.recipes[":id"].$get({ param: { id: SHAKSHUKA } })).status).toBe(404);
    const put = await client.recipes[":id"].$put({
      param: { id: SHAKSHUKA },
      json: {
        title: "Mine now",
        servings: 1,
        ingredientGroups: [{ ingredients: [{ key: "a", name: "Egg" }] }],
        steps: [{ text: "Eat." }],
      },
    });
    expect(put.status).toBe(404);
    expect((await client.recipes[":id"].$delete({ param: { id: SHAKSHUKA } })).status).toBe(404);

    expect(await catalogRecipe(SHAKSHUKA)).toEqual(before);
  });

  it("does not show Personal Recipes in the Catalog", async () => {
    const created = await api.clientFor(token).recipes.$post({
      json: {
        title: "My toast",
        servings: 1,
        ingredientGroups: [{ ingredients: [{ key: "a", name: "Bread" }] }],
        steps: [{ text: "Toast it." }],
      },
    });
    if (created.status !== 201) throw new Error(`create failed: ${created.status}`);
    const { id } = await created.json();

    const res = await api.clientFor(token).catalog[":id"].$get({ param: { id } });
    expect(res.status).toBe(404);
    const ids = (await page({ limit: "50" })).recipes.map((r) => r.id);
    expect(ids).not.toContain(id);
  });

  it("tells anyone a Catalog Recipe's title for its Recipe Link page, but no Personal Recipe", async () => {
    const link = (id: string, language?: string) =>
      api.client.links.catalog[":id"].$get(
        { param: { id } },
        {
          headers: {
            Origin: "https://site.example",
            ...(language && { "Accept-Language": language }),
          },
        },
      );

    const res = await link(SHAKSHUKA, "ru-RU,ru;q=0.9");
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await res.json()).toEqual({
      id: SHAKSHUKA,
      title: (await catalogRecipe(SHAKSHUKA, "ru")).title,
    });
    expect(await (await link(SHAKSHUKA)).json()).toEqual({
      id: SHAKSHUKA,
      title: (await catalogRecipe(SHAKSHUKA)).title,
    });

    const created = await api.clientFor(token).recipes.$post({
      json: {
        title: "My secret toast",
        servings: 1,
        ingredientGroups: [{ ingredients: [{ key: "a", name: "Bread" }] }],
        steps: [{ text: "Toast it." }],
      },
    });
    if (created.status !== 201) throw new Error(`create failed: ${created.status}`);
    expect((await link((await created.json()).id)).status).toBe(404);
    expect((await link("not-a-uuid")).status).toBe(404);
  });

  it("adds translations to Recipes seeded before, keeping their rows", async () => {
    const before = await catalogRecipe(OATS);
    const ko = FULL_SEED[1]?.translations.ko;

    expect(await addCatalogRecipes(api.db, FULL_SEED)).toBe(0);

    const recipe = await catalogRecipe(OATS, "ko");
    expect(recipe.title).toBe(ko?.title);
    expect(recipe.steps.map((s) => s.text)).toEqual(ko?.steps);
    expect(recipe.ingredientGroups[1]?.ingredients[0]?.name).toBe(ko?.ingredients?.banana?.name);
    expect(await catalogRecipe(OATS)).toEqual(before);
    expect((await catalogRecipe(SHAKSHUKA, "fr")).title).toBe(FULL_SEED[0]?.translations.fr?.title);
  });

  it("leaves translations alone when the seeded Recipe's English differs", async () => {
    const [shakshuka] = FULL_SEED;
    if (!shakshuka) throw new Error("no seed");
    const changed = {
      ...shakshuka,
      recipe: { ...shakshuka.recipe, title: "Baked eggs in tomato sauce" },
      translations: { ko: { title: "Changed" } },
    };

    expect(await addCatalogRecipes(api.db, [changed])).toBe(0);

    expect((await catalogRecipe(SHAKSHUKA, "ko")).title).toBe(shakshuka.translations.ko?.title);
    expect((await catalogRecipe(SHAKSHUKA)).title).toBe("Shakshuka");
  });

  it("requires a session", async () => {
    expect((await api.client.catalog.$get({ query: {} })).status).toBe(401);
  });
});
