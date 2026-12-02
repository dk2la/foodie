import {
  importProductNames,
  importProducts,
  readProductNames,
  readProductSeed,
  schema,
  searchProducts,
} from "@foodie/db";
import type { RecipeInput } from "@foodie/shared";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Personal Recipes (real Postgres)", () => {
  let onionId: string;

  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
    const [onion] = await searchProducts(api.db, "onion", { limit: 1 });
    if (!onion) throw new Error("the seed has no onion");
    onionId = onion.id;
  }, 120_000);

  function friedOnions(): RecipeInput {
    return {
      title: "  Fried onions ",
      description: "Sweet and golden.",
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 15,
      difficulty: "easy",
      cuisine: "French",
      tags: ["Quick", "vegan"],
      source: { url: "https://example.com/onions", author: "Ann" },
      ingredientGroups: [
        {
          name: null,
          ingredients: [
            {
              key: "onion",
              name: "Yellow onion",
              productId: onionId,
              quantity: { amount: 2, unit: "pcs" },
              note: "thinly sliced",
            },
            { key: "salt", name: "Sea salt flakes", quantity: null, note: "to taste" },
          ],
        },
        {
          name: "To serve",
          ingredients: [{ key: "bread", name: "Sourdough", quantity: { amount: 2, unit: "pcs" } }],
        },
      ],
      steps: [
        { text: "Fry the onion slowly.", timerSeconds: 900, ingredientKeys: ["onion"] },
        { text: "Season and serve on bread.", ingredientKeys: ["salt", "bread"] },
      ],
    };
  }

  async function createRecipe(token: string, input: RecipeInput = friedOnions()) {
    const res = await api.clientFor(token).recipes.$post({ json: input });
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    return res.json();
  }

  it("creates a Personal Recipe and reads it back in order", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);

    const res = await api.clientFor(token).recipes[":id"].$get({ param: { id: created.id } });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("unreachable");
    const recipe = await res.json();
    expect(recipe).toEqual(created);

    expect(recipe).toMatchObject({
      title: "Fried onions",
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 15,
      totalMinutes: null,
      difficulty: "easy",
      cuisine: "French",
      tags: ["quick", "vegan"],
      source: { url: "https://example.com/onions", author: "Ann" },
    });
    const [main, toServe] = recipe.ingredientGroups;
    expect(main?.name).toBeNull();
    expect(main?.ingredients).toMatchObject([
      {
        name: "Yellow onion",
        productId: onionId,
        quantity: { amount: 2, unit: "pcs" },
        note: "thinly sliced",
      },
      { name: "Sea salt flakes", productId: null, quantity: null, note: "to taste" },
    ]);
    expect(toServe?.name).toBe("To serve");

    const onion = main?.ingredients[0]?.id;
    const salt = main?.ingredients[1]?.id;
    const bread = toServe?.ingredients[0]?.id;
    expect(recipe.steps).toMatchObject([
      { text: "Fry the onion slowly.", timerSeconds: 900, ingredientIds: [onion] },
      { text: "Season and serve on bread.", timerSeconds: null, ingredientIds: [salt, bread] },
    ]);
  });

  it("returns each matched Product's facts for Nutrition, named in the UI language", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);
    const [onion] = await searchProducts(api.db, "onion", { limit: 1 });
    const [ruOnion] = await api.db
      .select({ name: schema.productNames.name })
      .from(schema.productNames)
      .where(
        and(eq(schema.productNames.productId, onionId), eq(schema.productNames.language, "ru")),
      );

    expect(ruOnion?.name).toBeTruthy();
    const res = await api
      .clientFor(token)
      .recipes[":id"].$get(
        { param: { id: created.id } },
        { headers: { "Accept-Language": "ru-RU,ru;q=0.9" } },
      );
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const [main] = (await res.json()).ingredientGroups;
    expect(main?.ingredients[0]?.product).toEqual({
      id: onionId,
      name: ruOnion?.name,
      caloriesPer100g: onion?.caloriesPer100g,
      proteinPer100g: onion?.proteinPer100g,
      fatPer100g: onion?.fatPer100g,
      carbsPer100g: onion?.carbsPer100g,
      pieceWeightG: onion?.pieceWeightG,
      densityGPerMl: onion?.densityGPerMl,
    });
    expect(main?.ingredients[1]?.product).toBeNull();
    // Without `lang` and with no saved language, Products are named in English.
    expect(created.ingredientGroups[0]?.ingredients[0]?.product?.name).toBe(onion?.name);
  });

  it("lists the Household's recipes, newest first", async () => {
    const token = await api.signInAsGuest();
    const first = await createRecipe(token);
    const second = await createRecipe(token, { ...friedOnions(), title: "Onion soup" });

    const res = await api.clientFor(token).recipes.$get();
    expect(res.status).toBe(200);
    const { recipes } = await res.json();
    expect(recipes.map((r) => r.id)).toEqual([second.id, first.id]);
    expect(recipes[0]).toMatchObject({ title: "Onion soup", servings: 2 });
  });

  it("keeps recipes private to their Household", async () => {
    const owner = await api.signInAsGuest();
    const stranger = await api.signInAsGuest();
    const recipe = await createRecipe(owner);

    const res = await api.clientFor(stranger).recipes[":id"].$get({ param: { id: recipe.id } });
    expect(res.status).toBe(404);

    const list = await (await api.clientFor(stranger).recipes.$get()).json();
    expect(list.recipes).toEqual([]);
  });

  it("answers 404 for an id that is not a uuid", async () => {
    const token = await api.signInAsGuest();
    const res = await api.clientFor(token).recipes[":id"].$get({ param: { id: "nope" } });
    expect(res.status).toBe(404);
  });

  it("rejects an invalid Recipe with the shared schema's issues", async () => {
    const token = await api.signInAsGuest();
    const res = await api
      .clientFor(token)
      .recipes.$post({ json: { ...friedOnions(), title: "", steps: [] } });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { issues: { path: (string | number)[] }[] };
    expect(body.issues.map((i) => i.path.join("."))).toEqual(["title", "steps"]);
  });

  it("rejects an Ingredient pointing at a Product that does not exist", async () => {
    const token = await api.signInAsGuest();
    const input = friedOnions();
    const onion = input.ingredientGroups[0]?.ingredients[0];
    if (!onion) throw new Error("fixture");
    onion.productId = "00000000-0000-4000-8000-000000000000";
    const res = await api.clientFor(token).recipes.$post({ json: input });
    expect(res.status).toBe(400);
  });

  it("replaces every part of a Recipe on edit and keeps its id", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);

    const edited: RecipeInput = {
      title: "Onion soup",
      servings: 4,
      totalMinutes: 60,
      tags: ["soup"],
      source: null,
      ingredientGroups: [
        {
          name: null,
          ingredients: [
            // An existing Ingredient id works as a key.
            { key: created.ingredientGroups[0]?.ingredients[0]?.id ?? "x", name: "Onion" },
            { key: "stock", name: "Beef stock", quantity: { amount: 1, unit: "l" } },
          ],
        },
      ],
      steps: [{ text: "Simmer everything.", ingredientKeys: ["stock"] }],
    };
    const res = await api
      .clientFor(token)
      .recipes[":id"].$put({ param: { id: created.id }, json: edited });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("unreachable");
    const recipe = await res.json();

    expect(recipe).toMatchObject({
      id: created.id,
      title: "Onion soup",
      description: "",
      servings: 4,
      prepMinutes: null,
      totalMinutes: 60,
      difficulty: null,
      cuisine: null,
      tags: ["soup"],
      source: null,
      createdAt: created.createdAt,
    });
    expect(recipe.updatedAt > created.updatedAt).toBe(true);
    expect(recipe.ingredientGroups).toHaveLength(1);
    const [onion, stock] = recipe.ingredientGroups[0]?.ingredients ?? [];
    expect(onion).toMatchObject({ name: "Onion", productId: null, quantity: null });
    expect(recipe.steps).toMatchObject([
      { text: "Simmer everything.", ingredientIds: [stock?.id] },
    ]);

    const read = await api.clientFor(token).recipes[":id"].$get({ param: { id: created.id } });
    expect(await read.json()).toEqual(recipe);
  });

  it("rejects an invalid edit and leaves the Recipe as it was", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);
    const res = await api
      .clientFor(token)
      .recipes[":id"].$put({ param: { id: created.id }, json: { ...friedOnions(), steps: [] } });
    expect(res.status).toBe(400);
    const read = await api.clientFor(token).recipes[":id"].$get({ param: { id: created.id } });
    expect(await read.json()).toEqual(created);
  });

  it("deletes a Recipe with everything in it", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);
    const client = api.clientFor(token);

    const res = await client.recipes[":id"].$delete({ param: { id: created.id } });
    expect(res.status).toBe(204);
    expect((await client.recipes[":id"].$get({ param: { id: created.id } })).status).toBe(404);
    expect((await (await client.recipes.$get()).json()).recipes).toEqual([]);
    expect((await client.recipes[":id"].$delete({ param: { id: created.id } })).status).toBe(404);
  });

  it("does not let a Household edit or delete another Household's Recipe", async () => {
    const owner = await api.signInAsGuest();
    const stranger = await api.signInAsGuest();
    const recipe = await createRecipe(owner);

    const put = await api
      .clientFor(stranger)
      .recipes[":id"].$put({ param: { id: recipe.id }, json: { ...friedOnions(), title: "Mine" } });
    expect(put.status).toBe(404);
    const del = await api.clientFor(stranger).recipes[":id"].$delete({ param: { id: recipe.id } });
    expect(del.status).toBe(404);

    const read = await api.clientFor(owner).recipes[":id"].$get({ param: { id: recipe.id } });
    expect(await read.json()).toEqual(recipe);
  });

  it("answers 404 when editing or deleting an id that is not a uuid", async () => {
    const client = api.clientFor(await api.signInAsGuest());
    expect(
      (await client.recipes[":id"].$put({ param: { id: "nope" }, json: friedOnions() })).status,
    ).toBe(404);
    expect((await client.recipes[":id"].$delete({ param: { id: "nope" } })).status).toBe(404);
  });

  it("requires a session", async () => {
    expect((await api.client.recipes.$get()).status).toBe(401);
    expect((await api.client.recipes.$post({ json: friedOnions() })).status).toBe(401);
    const id = "00000000-0000-4000-8000-000000000000";
    expect(
      (await api.client.recipes[":id"].$put({ param: { id }, json: friedOnions() })).status,
    ).toBe(401);
    expect((await api.client.recipes[":id"].$delete({ param: { id } })).status).toBe(401);
  });
});
