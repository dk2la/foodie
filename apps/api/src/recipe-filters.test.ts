import { importProducts, readProductSeed, schema } from "@foodie/db";
import {
  type Allergy,
  type DietType,
  HEALTH_CONSENT_VERSION,
  type HealthProfileInput,
  healthProfileFilters,
  NO_RECIPE_FILTERS,
  type RecipeFilters,
  type RecipeInput,
  recipeFiltersQuery,
} from "@foodie/shared";
import { inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addCatalogRecipes } from "./catalog.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();
const CATALOG_SEED = (await readCatalogSeed()).slice(0, 4);

/** USDA names of the Products the test Recipes use, by a short key. */
const PRODUCTS = {
  onion: "Onions, raw",
  milk: "Milk, whole, 3.25% milkfat, with added vitamin D",
  eggs: "Eggs, Grade A, Large, egg whole",
  salmon: "Fish, salmon, Atlantic, wild, raw",
  chicken: "Chicken, broilers or fryers, breast, meat and skin, raw",
  bread: "Bread, whole-wheat, commercially prepared",
  peanuts: "Peanuts, all types, raw",
  tofu: "Tofu, raw, firm, prepared with calcium sulfate",
} as const;
type ProductKey = keyof typeof PRODUCTS;

describe.skipIf(!testDatabaseUrl)("Recipe filters (real Postgres)", () => {
  let token: string;
  const productIds = new Map<ProductKey, string>();
  const ids: Record<string, string> = {};

  function recipe(
    title: string,
    products: (ProductKey | null)[],
    extra: Partial<RecipeInput> = {},
  ): RecipeInput {
    return {
      title,
      servings: 2,
      ingredientGroups: [
        {
          ingredients: products.map((p, i) => ({
            key: `i${i}`,
            name: p ?? "Something unmatched",
            productId: p ? (productIds.get(p) ?? null) : null,
          })),
        },
      ],
      steps: [{ text: "Cook." }],
      ...extra,
    };
  }

  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await addCatalogRecipes(api.db, CATALOG_SEED);
    const rows = await api.db
      .select({ id: schema.products.id, name: schema.products.name })
      .from(schema.products)
      .where(inArray(schema.products.name, Object.values(PRODUCTS)));
    for (const [key, name] of Object.entries(PRODUCTS)) {
      const row = rows.find((r) => r.name === name);
      if (!row) throw new Error(`the seed has no "${name}"`);
      productIds.set(key as ProductKey, row.id);
    }

    token = await api.signInAsGuest();
    const recipes: RecipeInput[] = [
      recipe("Onion tofu stir-fry", ["onion", "tofu"], {
        cuisine: "Chinese",
        tags: ["quick", "dinner"],
        totalMinutes: 20,
      }),
      recipe("Omelette", ["eggs", "milk", "onion"], {
        cuisine: "French",
        tags: ["breakfast", "quick"],
        prepMinutes: 5,
        cookMinutes: 10,
      }),
      recipe("Salmon on toast", ["salmon", "bread"], {
        cuisine: "french",
        tags: ["dinner"],
        cookMinutes: 25,
      }),
      recipe("Chicken satay", ["chicken", "peanuts"], {
        cuisine: "Thai",
        tags: ["dinner"],
        totalMinutes: 60,
      }),
      recipe("Mystery soup", ["onion", null], { tags: ["dinner"] }),
    ];
    for (const input of recipes) {
      const res = await api.clientFor(token).recipes.$post({ json: input });
      if (res.status !== 201) throw new Error(`create failed: ${res.status}`);
      ids[input.title] = (await res.json()).id;
    }
  }, 120_000);

  async function titles(filters: Partial<RecipeFilters>): Promise<string[]> {
    const query = recipeFiltersQuery({ ...NO_RECIPE_FILTERS, ...filters });
    const res = await api.clientFor(token).recipes.$get({ query });
    expect(res.status).toBe(200);
    const { recipes } = await res.json();
    return recipes.map((r) => r.title).sort();
  }

  it("lists everything without filters", async () => {
    expect(await titles({})).toHaveLength(5);
  });

  it("filters by tags: every tag must be there", async () => {
    expect(await titles({ tags: ["quick"] })).toEqual(["Omelette", "Onion tofu stir-fry"]);
    expect(await titles({ tags: ["quick", "dinner"] })).toEqual(["Onion tofu stir-fry"]);
    expect(await titles({ tags: ["brunch"] })).toEqual([]);
  });

  it("filters by cuisine, ignoring case, any of several", async () => {
    expect(await titles({ cuisines: ["French"] })).toEqual(["Omelette", "Salmon on toast"]);
    expect(await titles({ cuisines: ["thai", "chinese"] })).toEqual([
      "Chicken satay",
      "Onion tofu stir-fry",
    ]);
  });

  it("filters by time: total time, else prep plus cook; no time is left out", async () => {
    expect(await titles({ maxMinutes: 15 })).toEqual(["Omelette"]);
    expect(await titles({ maxMinutes: 25 })).toEqual([
      "Omelette",
      "Onion tofu stir-fry",
      "Salmon on toast",
    ]);
  });

  it("filters by diet from the Products, leaving out Recipes with unmatched Ingredients", async () => {
    expect(await titles({ diet: "vegan" })).toEqual(["Onion tofu stir-fry"]);
    expect(await titles({ diet: "vegetarian" })).toEqual(["Omelette", "Onion tofu stir-fry"]);
    expect(await titles({ diet: "pescatarian" })).toEqual([
      "Omelette",
      "Onion tofu stir-fry",
      "Salmon on toast",
    ]);
    expect(await titles({ diet: "omnivore" })).toHaveLength(5);
  });

  it("filters out allergens found in the Products", async () => {
    expect(await titles({ allergens: ["milk"] })).toEqual([
      "Chicken satay",
      "Onion tofu stir-fry",
      "Salmon on toast",
    ]);
    expect(await titles({ allergens: ["gluten", "peanuts"] })).toEqual([
      "Omelette",
      "Onion tofu stir-fry",
    ]);
    expect(await titles({ allergens: ["soy"] })).toEqual([
      "Chicken satay",
      "Omelette",
      "Salmon on toast",
    ]);
  });

  it("combines filters", async () => {
    expect(
      await titles({
        tags: ["quick"],
        cuisines: ["French", "Chinese"],
        maxMinutes: 30,
        diet: "vegetarian",
        allergens: ["eggs"],
      }),
    ).toEqual(["Onion tofu stir-fry"]);
    expect(await titles({ tags: ["dinner"], diet: "pescatarian", allergens: ["gluten"] })).toEqual([
      "Onion tofu stir-fry",
    ]);
  });

  it("combines with search", async () => {
    const res = await api.clientFor(token).recipes.$get({
      query: { q: "onion", ...recipeFiltersQuery({ ...NO_RECIPE_FILTERS, diet: "vegetarian" }) },
    });
    expect(res.status).toBe(200);
    const found = (await res.json()).recipes.map((r) => r.title).sort();
    // Mystery soup has onion too, but an unmatched Ingredient.
    expect(found).toEqual(["Omelette", "Onion tofu stir-fry"]);
  });

  it("treats a Product whose facts are not derived yet as unknown", async () => {
    const [underived] = await api.db
      .insert(schema.products)
      .values({
        name: "Filter test Product without facts",
        source: "test",
        caloriesPer100g: 0,
        proteinPer100g: 0,
        fatPer100g: 0,
        carbsPer100g: 0,
      })
      .returning({ id: schema.products.id });
    const other = api.clientFor(await api.signInAsGuest());
    const input = recipe("Plain", []);
    input.ingredientGroups = [
      { ingredients: [{ key: "a", name: "Mystery", productId: underived?.id ?? null }] },
    ];
    expect((await other.recipes.$post({ json: input })).status).toBe(201);

    const list = async (query: Record<string, string>) =>
      (await (await other.recipes.$get({ query })).json()).recipes.length;
    expect(await list({})).toBe(1);
    expect(await list({ diet: "omnivore" })).toBe(1);
    expect(await list({ diet: "vegan" })).toBe(0);
    expect(await list({ allergen: "milk" })).toBe(0);
  });

  it("answers 400 to filters it does not know", async () => {
    const client = api.clientFor(token);
    expect((await client.recipes.$get({ query: { diet: "keto" } })).status).toBe(400);
    expect((await client.recipes.$get({ query: { allergen: "celery" } })).status).toBe(400);
    expect((await client.catalog.$get({ query: { maxMinutes: "soon" } })).status).toBe(400);
  });

  it("offers the Household's own tags and cuisines", async () => {
    const res = await api.clientFor(token).recipes.facets.$get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      tags: ["breakfast", "dinner", "quick"],
      cuisines: ["Chinese", "French", "Thai"],
    });
  });

  it("filters the Catalog the same way and offers its tags and cuisines", async () => {
    const client = api.clientFor(token);
    const catalogTitles = async (filters: Partial<RecipeFilters>) => {
      const query = recipeFiltersQuery({ ...NO_RECIPE_FILTERS, ...filters });
      const res = await client.catalog.$get({ query: { ...query, limit: "50" } });
      expect(res.status).toBe(200);
      // Other test files may add more Catalog Recipes; look at the ones added here.
      const seedIds = new Set(CATALOG_SEED.map((r) => r.id));
      return (await res.json()).recipes
        .filter((r) => seedIds.has(r.id))
        .map((r) => r.title)
        .sort();
    };
    expect(await catalogTitles({ tags: ["breakfast"], allergens: ["milk"] })).toEqual([
      "Avocado toast",
      "Shakshuka",
    ]);
    expect(await catalogTitles({ diet: "vegan", maxMinutes: 15 })).toEqual(["Avocado toast"]);
    // The lentil soup has an unmatched Ingredient (water), so no diet filter can vouch for it.
    expect(await catalogTitles({ cuisines: ["turkish"] })).toEqual(["Red lentil soup"]);
    expect(await catalogTitles({ cuisines: ["turkish"], diet: "vegan" })).toEqual([]);

    const facets = await (await client.catalog.facets.$get()).json();
    expect(facets.tags).toContain("breakfast");
    expect(facets.cuisines).toContain("Turkish");
  });

  describe("from a Health Profile (ADR 0048)", () => {
    /** A new User whose Health Profile has this diet type and these allergies. */
    async function userWith(dietType: DietType, allergies: Allergy[]) {
      const client = api.clientFor(await api.signInAsGuest());
      const hp = client["health-profile"];
      expect((await hp.consent.$put({ json: { version: HEALTH_CONSENT_VERSION } })).status).toBe(
        200,
      );
      const input: HealthProfileInput = {
        sex: null,
        age: null,
        heightCm: null,
        weightKg: null,
        activityLevel: null,
        goal: null,
        pace: null,
        bodyFatPercent: null,
        dietType,
        allergies,
        redFlags: [],
        dislikedProductIds: [],
      };
      expect((await hp.$put({ json: input })).status).toBe(200);
      const { healthProfile } = await (await hp.$get()).json();
      return { client, filters: healthProfileFilters(healthProfile) };
    }

    async function catalogTitles(
      client: ReturnType<typeof api.clientFor>,
      filters: RecipeFilters,
      q?: string,
    ) {
      const query = { ...recipeFiltersQuery(filters), limit: "50", ...(q ? { q } : {}) };
      const res = await client.catalog.$get({ query });
      expect(res.status).toBe(200);
      const seedIds = new Set(CATALOG_SEED.map((r) => r.id));
      return (await res.json()).recipes
        .filter((r) => seedIds.has(r.id))
        .map((r) => r.title)
        .sort();
    }

    it("hides Catalog Recipes that don't fit a vegetarian profile", async () => {
      const { client, filters } = await userWith("vegetarian", []);
      expect(filters).toEqual({ ...NO_RECIPE_FILTERS, diet: "vegetarian" });
      const titles = await catalogTitles(client, filters);
      expect(titles).toEqual(expect.arrayContaining(["Avocado toast", "Shakshuka"]));
      // The lentil soup's water has no Product, so it cannot be vouched for.
      expect(titles).not.toContain("Red lentil soup");
      // Switched off, everything is back.
      expect(await catalogTitles(client, NO_RECIPE_FILTERS)).toHaveLength(CATALOG_SEED.length);
    });

    it("hides Catalog Recipes with an allergen, in search too", async () => {
      const { client, filters } = await userWith("vegetarian", ["eggs"]);
      const titles = await catalogTitles(client, filters);
      expect(titles).toContain("Avocado toast");
      expect(titles).not.toContain("Shakshuka");
      expect(await catalogTitles(client, filters, "eggs")).toEqual([]);

      const glutenFree = await userWith("omnivore", ["gluten"]);
      expect(glutenFree.filters).toEqual({ ...NO_RECIPE_FILTERS, allergens: ["gluten"] });
      const glutenFreeTitles = await catalogTitles(glutenFree.client, glutenFree.filters);
      expect(glutenFreeTitles).toContain("Shakshuka");
      expect(glutenFreeTitles).not.toContain("Avocado toast");
      expect(glutenFreeTitles).not.toContain("Overnight oats with banana");
    });
  });
});
