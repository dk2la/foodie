import {
  importProductNames,
  importProducts,
  readProductNames,
  readProductSeed,
  searchProducts,
} from "@foodie/db";
import type { RecipeInput } from "@foodie/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { addCatalogRecipes } from "./catalog.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();
const CATALOG_SEED = (await readCatalogSeed()).slice(0, 4);

const SHAKSHUKA = "c47a1000-0000-4000-8000-000000000001";
const OATS = "c47a1000-0000-4000-8000-000000000002";
const LENTIL_SOUP = "c47a1000-0000-4000-8000-000000000003";
const SEED_IDS = new Set(CATALOG_SEED.map((s) => s.id));

describe.skipIf(!testDatabaseUrl)("Recipe search (real Postgres)", () => {
  let token: string;
  let onionId: string;

  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
    await addCatalogRecipes(api.db, CATALOG_SEED);
    token = await api.signInAsGuest();
    const [onion] = await searchProducts(api.db, "onion", { limit: 1 });
    if (!onion) throw new Error("the seed has no onion");
    onionId = onion.id;
  }, 120_000);

  /** Ids of the seeded Catalog Recipes matching `q`, in the order the API returns them. */
  async function catalog(q: string, language = "en") {
    const res = await api
      .clientFor(token)
      .catalog.$get({ query: { q, limit: "50" } }, { headers: { "Accept-Language": language } });
    expect(res.status).toBe(200);
    const { recipes } = await res.json();
    return recipes.map((r) => r.id).filter((id) => SEED_IDS.has(id));
  }

  describe("Catalog Recipes", () => {
    it("matches the title by whole and partial words", async () => {
      expect(await catalog("lentil")).toEqual([LENTIL_SOUP]);
      expect(await catalog("shak")).toEqual([SHAKSHUKA]);
      expect(await catalog("  OVERNIGHT ")).toEqual([OATS]);
    });

    it("matches the title in the UI language", async () => {
      expect(await catalog("чечевиц", "ru")).toEqual([LENTIL_SOUP]);
      expect(await catalog("овсянка", "ru")).toEqual([OATS]);
      expect(await catalog("Linsensuppe", "de")).toEqual([LENTIL_SOUP]);
    });

    it("tolerates typos in the title", async () => {
      expect(await catalog("shakshuk")).toEqual([SHAKSHUKA]);
      expect(await catalog("lentl soup")).toEqual([LENTIL_SOUP]);
    });

    it("matches Products used in Ingredients, in the UI language and with typos", async () => {
      // The Ingredient is named "Carrot"; only the Product carries the Russian name.
      expect(await catalog("морковь", "ru")).toEqual([LENTIL_SOUP]);
      expect(await catalog("моркавь", "ru")).toEqual([LENTIL_SOUP]);
      expect(await catalog("tomatos")).toEqual([SHAKSHUKA]);
      expect(await catalog("cinamon")).toEqual([OATS]);
    });

    it("needs every word to match the title or a Product", async () => {
      expect(await catalog("egg tomato")).toEqual([SHAKSHUKA]);
      expect(await catalog("soup carrot")).toEqual([LENTIL_SOUP]);
      expect(await catalog("суп морковь", "ru")).toEqual([LENTIL_SOUP]);
      expect(await catalog("soup banana")).toEqual([]);
      // Stop words do not need to match.
      expect(await catalog("soup with lentils")).toEqual([LENTIL_SOUP]);
    });

    it("finds every Recipe that uses the Product", async () => {
      const ids = await catalog("onion");
      expect(ids.sort()).toEqual([SHAKSHUKA, LENTIL_SOUP].sort());
    });

    it("pages search results and lists everything for an empty query", async () => {
      const first = await api.clientFor(token).catalog.$get({ query: { q: "onion", limit: "1" } });
      const page = await first.json();
      expect(page.recipes).toHaveLength(1);
      expect(page.nextOffset).toBe(1);

      expect(await catalog("   ")).toHaveLength(CATALOG_SEED.length);
      expect(await catalog("?!")).toHaveLength(CATALOG_SEED.length);
    });
  });

  describe("Personal Recipes", () => {
    function recipe(title: string, ingredient: { name: string; productId?: string }): RecipeInput {
      return {
        title,
        servings: 2,
        ingredientGroups: [{ ingredients: [{ key: "a", ...ingredient }] }],
        steps: [{ text: "Cook.", ingredientKeys: ["a"] }],
      };
    }

    async function create(owner: string, input: RecipeInput): Promise<string> {
      const res = await api.clientFor(owner).recipes.$post({ json: input });
      expect(res.status).toBe(201);
      if (res.status !== 201) throw new Error("unreachable");
      return (await res.json()).id;
    }

    async function mine(owner: string, q: string, language = "en") {
      const res = await api
        .clientFor(owner)
        .recipes.$get({ query: { q } }, { headers: { "Accept-Language": language } });
      expect(res.status).toBe(200);
      return (await res.json()).recipes.map((r) => r.title);
    }

    it("matches titles and Products of the Household's own Recipes only", async () => {
      const owner = await api.signInAsGuest();
      const stranger = await api.signInAsGuest();
      await create(owner, recipe("Onion tart", { name: "Flour" }));
      await create(owner, recipe("Steak", { name: "Shallot", productId: onionId }));
      await create(owner, recipe("Pancakes", { name: "Milk" }));
      await create(stranger, recipe("Onion soup", { name: "Water" }));

      // Title matches come first, then Product matches, though the steak is newer.
      expect(await mine(owner, "onion")).toEqual(["Onion tart", "Steak"]);
      expect(await mine(owner, "onins")).toEqual(["Onion tart", "Steak"]);
      expect(await mine(owner, "лук", "ru")).toEqual(["Steak"]);
      expect(await mine(owner, "pancake milk")).toEqual(["Pancakes"]);
      expect(await mine(owner, "steak flour")).toEqual([]);
      expect(await mine(owner, "")).toHaveLength(3);
      expect(await mine(stranger, "onion")).toEqual(["Onion soup"]);
    });

    it("lists title matches in the usual order, newest first, however close the match", async () => {
      const owner = await api.signInAsGuest();
      await create(owner, recipe("Lentil soup", { name: "Water" }));
      // A typo in the title still matches it; the newer Recipe comes first.
      await create(owner, recipe("Lentl stew", { name: "Salt" }));
      await create(owner, recipe("Dal", { name: "Red lentils" }));

      expect(await mine(owner, "lentil")).toEqual(["Lentl stew", "Lentil soup", "Dal"]);
    });

    it("matches an Ingredient's own name only when it has no Product", async () => {
      const owner = await api.signInAsGuest();
      await create(owner, recipe("Steak", { name: "Kvorbel onion", productId: onionId }));
      await create(owner, recipe("Pancakes", { name: "Kvorbel milk" }));

      // The Steak's Ingredient is its Product (onion), not its own name.
      expect(await mine(owner, "kvorbel")).toEqual(["Pancakes"]);
      expect(await mine(owner, "onion")).toEqual(["Steak"]);
    });
  });
});
