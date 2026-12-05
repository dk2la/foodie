import {
  importProductNames,
  importProducts,
  readProductNames,
  readProductSeed,
  schema,
} from "@foodie/db";
import { type Recipe, type RecipeInput, recipeToInput } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addCatalogRecipes, type CatalogRecipeSeed, linkCatalogPhotos } from "./catalog.js";
import type { CatalogPhotos } from "./catalog-photos.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";
import { MEMORY_PHOTO_URL } from "./test/memory-photo-store.js";

const api = createTestApi();

/** The four hand-written Recipes the catalog starts with; generated ones follow them. */
const CATALOG_SEED = (await readCatalogSeed()).slice(0, 4);

/**
 * A Recipe only this file seeds (other test files seed the catalog in parallel), for translations
 * that are missing and added later. Removed again at the end, so it never shows in their lists.
 */
const LATE: CatalogRecipeSeed = {
  id: "c47a1000-0000-4000-8000-0000000000aa",
  recipe: {
    title: "Zzyzx porridge",
    description: "A test dish.",
    servings: 1,
    ingredientGroups: [
      { name: "Base", ingredients: [{ key: "grain", name: "Zzyzx grain", note: "rinsed" }] },
    ],
    steps: [{ text: "Simmer the grain for 10 minutes.", ingredientKeys: ["grain"] }],
  },
  translations: {
    ru: {
      title: "Каша зизикс",
      groupNames: ["Основа"],
      ingredients: { grain: { name: "Крупа зизикс", note: "промыть" } },
      steps: ["Варите крупу 10 минут."],
    },
  },
};
const LATE_JA = {
  title: "ジジクス粥",
  groupNames: ["ベース"],
  ingredients: { grain: { name: "ジジクス穀物", note: "洗う" } },
  steps: ["穀物を10分煮ます。"],
};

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

  it("titles the list in the UI language", async () => {
    const titles = async (language: string) =>
      (await page({ limit: "50" }, language)).recipes.map((r) => r.title);
    expect(await titles("ru")).toContain("Шакшука");
    expect(await titles("ru")).toContain("Ленивая овсянка с бананом");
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

  /** Saves the edit form opened on a Catalog Recipe; `json` is what the form submits. */
  async function fork(id: string, json: RecipeInput, language = "en") {
    return api
      .clientFor(token)
      .catalog[":id"].fork.$post(
        { param: { id }, json },
        { headers: { "Accept-Language": language } },
      );
  }

  async function forksOf(id: string) {
    return api.db
      .select({ id: schema.recipes.id })
      .from(schema.recipes)
      .where(eq(schema.recipes.forkedFromId, id));
  }

  it("forks a Catalog Recipe into a Personal Recipe in the UI language", async () => {
    const original = await catalogRecipe(OATS, "ru");

    const res = await fork(OATS, recipeToInput(original), "ru");
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    const copy = await res.json();

    expect(copy.id).not.toBe(OATS);
    expect(copy.title).toBe("Ленивая овсянка с бананом");
    expect(copy.steps.map((s) => s.text)).toEqual(original.steps.map((s) => s.text));
    expect(copy.steps.map((s) => s.timerSeconds)).toEqual(
      original.steps.map((s) => s.timerSeconds),
    );
    expect(copy.ingredientGroups.map((g) => g.name)).toEqual([null, "Для подачи"]);
    const names = (r: Recipe) =>
      r.ingredientGroups.flatMap((g) => g.ingredients.map((i) => i.name));
    expect(names(copy)).toEqual(names(original));
    const products = (r: Recipe) =>
      r.ingredientGroups.flatMap((g) => g.ingredients.map((i) => i.productId));
    expect(products(copy)).toEqual(products(original));
    // Step links point at the copy's own Ingredients.
    const firstGroup = copy.ingredientGroups[0]?.ingredients.map((i) => i.id);
    expect(copy.steps[0]?.ingredientIds).toEqual(firstGroup);

    // The Fork is a Personal Recipe of the caller's Household that remembers its origin.
    const client = api.clientFor(token);
    const list = await (await client.recipes.$get()).json();
    expect(list.recipes.map((r) => r.id)).toContain(copy.id);
    const [row] = await api.db
      .select({ forkedFromId: schema.recipes.forkedFromId })
      .from(schema.recipes)
      .where(eq(schema.recipes.id, copy.id));
    expect(row?.forkedFromId).toBe(OATS);
    // Its text is its own now: it stays in the language it was forked in.
    const english = await client.recipes[":id"].$get(
      { param: { id: copy.id } },
      { headers: { "Accept-Language": "en" } },
    );
    if (english.status !== 200) throw new Error(`read failed: ${english.status}`);
    expect((await english.json()).title).toBe("Ленивая овсянка с бананом");
  });

  it("creates nothing until the edit form is saved, then a Fork with the edits", async () => {
    const before = await forksOf(SHAKSHUKA);
    // Opening the edit form only reads the Catalog Recipe; leaving it saves nothing.
    const original = await catalogRecipe(SHAKSHUKA);
    expect(await forksOf(SHAKSHUKA)).toEqual(before);

    const res = await fork(SHAKSHUKA, { ...recipeToInput(original), title: "My shakshuka" });
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    const saved = await res.json();
    expect(saved.title).toBe("My shakshuka");
    expect((await forksOf(SHAKSHUKA)).map((r) => r.id).sort()).toEqual(
      [...before.map((r) => r.id), saved.id].sort(),
    );
    expect(await catalogRecipe(SHAKSHUKA)).toEqual(original);
  });

  it("rejects an invalid edit without forking", async () => {
    const before = await forksOf(OATS);
    const res = await fork(OATS, { ...recipeToInput(await catalogRecipe(OATS)), title: "" });
    expect(res.status).toBe(400);
    expect(await forksOf(OATS)).toEqual(before);
  });

  it("leaves the Catalog Recipe unchanged when its Fork is edited or deleted", async () => {
    const before = { en: await catalogRecipe(SHAKSHUKA), ru: await catalogRecipe(SHAKSHUKA, "ru") };

    const res = await fork(SHAKSHUKA, recipeToInput(before.en));
    if (res.status !== 201) throw new Error(`fork failed: ${res.status}`);
    const { id } = await res.json();
    const client = api.clientFor(token);
    const put = await client.recipes[":id"].$put({
      param: { id },
      json: {
        title: "My shakshuka",
        servings: 1,
        ingredientGroups: [{ ingredients: [{ key: "a", name: "Egg" }] }],
        steps: [{ text: "Eat." }],
      },
    });
    expect(put.status).toBe(200);
    expect(await catalogRecipe(SHAKSHUKA)).toEqual(before.en);
    expect(await catalogRecipe(SHAKSHUKA, "ru")).toEqual(before.ru);

    expect((await client.recipes[":id"].$delete({ param: { id } })).status).toBe(204);
    expect(await catalogRecipe(SHAKSHUKA)).toEqual(before.en);
  });

  it("does not fork a Personal Recipe or an unknown id", async () => {
    const created = await api.clientFor(token).recipes.$post({
      json: {
        title: "My eggs",
        servings: 1,
        ingredientGroups: [{ ingredients: [{ key: "a", name: "Egg" }] }],
        steps: [{ text: "Boil." }],
      },
    });
    if (created.status !== 201) throw new Error(`create failed: ${created.status}`);
    const { id } = await created.json();

    const input = recipeToInput(await catalogRecipe(OATS));
    expect((await fork(id, input)).status).toBe(404);
    expect((await fork("c47a1000-0000-4000-8000-0000000000ff", input)).status).toBe(404);
    expect((await fork("not-a-uuid", input)).status).toBe(404);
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

  describe("translated later", () => {
    afterAll(async () => {
      await api.db.delete(schema.recipes).where(eq(schema.recipes.id, LATE.id));
    });

    it("shows English where a language has no translation", async () => {
      expect(await addCatalogRecipes(api.db, [LATE])).toBe(1);

      const titles = async (language: string) =>
        (await page({ limit: "50" }, language)).recipes.map((r) => r.title);
      expect(await titles("ru")).toContain("Каша зизикс");
      expect(await titles("ja")).toContain("Zzyzx porridge");
      const recipe = await catalogRecipe(LATE.id, "ja");
      expect(recipe.ingredientGroups[0]?.name).toBe("Base");
      expect(recipe.ingredientGroups[0]?.ingredients[0]).toMatchObject({
        name: "Zzyzx grain",
        note: "rinsed",
      });
      expect(recipe.steps[0]?.text).toBe("Simmer the grain for 10 minutes.");
    });

    it("adds translations to a Recipe seeded before, keeping its rows", async () => {
      const before = await catalogRecipe(LATE.id);

      const translated = { ...LATE, translations: { ...LATE.translations, ja: LATE_JA } };
      expect(await addCatalogRecipes(api.db, [translated])).toBe(0);

      const recipe = await catalogRecipe(LATE.id, "ja");
      expect(recipe.title).toBe("ジジクス粥");
      expect(recipe.ingredientGroups[0]?.name).toBe("ベース");
      expect(recipe.ingredientGroups[0]?.ingredients[0]).toMatchObject({
        name: "ジジクス穀物",
        note: "洗う",
      });
      expect(recipe.steps[0]?.text).toBe("穀物を10分煮ます。");
      expect(await catalogRecipe(LATE.id)).toEqual(before);
      expect((await catalogRecipe(LATE.id, "ru")).title).toBe("Каша зизикс");
    });

    it("leaves translations alone when the seeded Recipe's English differs", async () => {
      const changed = {
        ...LATE,
        recipe: { ...LATE.recipe, title: "Zzyzx gruel" },
        translations: { ja: { ...LATE_JA, title: "Changed" }, ko: { title: "Changed" } },
      };
      expect(await addCatalogRecipes(api.db, [changed])).toBe(0);

      expect((await catalogRecipe(LATE.id, "ja")).title).toBe("ジジクス粥");
      expect((await catalogRecipe(LATE.id, "ko")).title).toBe("Zzyzx porridge");
    });
  });

  it("shows the photos linked from the manifest; linking again changes nothing", async () => {
    const personal = await api.clientFor(token).recipes.$post({
      json: {
        title: "Toast",
        servings: 1,
        ingredientGroups: [{ name: null, ingredients: [{ key: "bread", name: "Bread" }] }],
        steps: [{ text: "Toast the bread.", ingredientKeys: ["bread"] }],
      },
    });
    if (personal.status !== 201) throw new Error(`create failed: ${personal.status}`);
    const personalId = (await personal.json()).id;
    const origin = { kind: "generated", model: "m", prompt: "p" } as const;
    const manifest: CatalogPhotos = {
      [SHAKSHUKA]: { photoKey: `catalog/${SHAKSHUKA}/0123456789abcdef`, addedAt: "", origin },
      // Never a Personal Recipe, and an id that is not seeded is skipped.
      [personalId]: { photoKey: "catalog/x/0123456789abcdef", addedAt: "", origin },
      "c47a1000-0000-4000-8000-0000000000ff": { photoKey: "catalog/y/1", addedAt: "", origin },
    };

    expect(await linkCatalogPhotos(api.db, manifest)).toBe(1);
    expect(await linkCatalogPhotos(api.db, manifest)).toBe(0);

    const expected = {
      small: `${MEMORY_PHOTO_URL}/catalog/${SHAKSHUKA}/0123456789abcdef-small.webp`,
      large: `${MEMORY_PHOTO_URL}/catalog/${SHAKSHUKA}/0123456789abcdef-large.webp`,
    };
    expect((await catalogRecipe(SHAKSHUKA)).photo).toEqual(expected);
    const listed = (await page({ limit: "50" })).recipes;
    expect(listed.find((r) => r.id === SHAKSHUKA)?.photo).toEqual(expected);
    expect(listed.find((r) => r.id === OATS)?.photo).toBeNull();
    const own = await api.clientFor(token).recipes[":id"].$get({ param: { id: personalId } });
    expect(own.status === 200 && (await own.json()).photo).toBeNull();
  });

  it("requires a session", async () => {
    expect((await api.client.catalog.$get({ query: {} })).status).toBe(401);
    const json = recipeToInput(await catalogRecipe(OATS));
    expect((await api.client.catalog[":id"].fork.$post({ param: { id: OATS }, json })).status).toBe(
      401,
    );
  });
});
