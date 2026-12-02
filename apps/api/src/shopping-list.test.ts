import { schema } from "@foodie/db";
import type { Quantity } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Shopping List (real Postgres)", () => {
  async function newHousehold() {
    return api.clientFor(await api.signInAsGuest());
  }
  type Client = Awaited<ReturnType<typeof newHousehold>>;

  /** A Product of its own, so other tests' Product searches don't find it. */
  async function product(name: string, facts: { pieceWeightG?: number } = {}) {
    const [row] = await api.db
      .insert(schema.products)
      .values({
        name: `${name} ${crypto.randomUUID()}`,
        source: "foundation",
        caloriesPer100g: 40,
        proteinPer100g: 1,
        fatPer100g: 0,
        carbsPer100g: 9,
        ...facts,
      })
      .returning({ id: schema.products.id, name: schema.products.name });
    if (!row) throw new Error("inserting a Product failed");
    return row;
  }

  type Line = { name: string; productId?: string; quantity: Quantity | null };

  async function createRecipe(client: Client, servings: number, lines: Line[]) {
    const res = await client.recipes.$post({
      json: {
        title: "Soup",
        servings,
        ingredientGroups: [
          { name: null, ingredients: lines.map((line, i) => ({ key: `i${i}`, ...line })) },
        ],
        steps: [{ text: "Cook." }],
      },
    });
    if (res.status !== 201) throw new Error(`Creating a recipe failed: ${res.status}`);
    return (await res.json()).id;
  }

  async function plan(client: Client, recipeId: string, date: string, servings?: number) {
    const slots = await client["meal-plan"].$get({ query: { from: date, to: date } });
    if (slots.status !== 200) throw new Error(`Listing failed: ${slots.status}`);
    const [slot] = (await slots.json()).mealSlots;
    if (!slot) throw new Error("no Meal Slot");
    const res = await client["meal-plan"]["planned-meals"].$post({
      json: { id: crypto.randomUUID(), date, mealSlotId: slot.id, recipeId, servings },
    });
    if (res.status !== 201) throw new Error(`Planning failed: ${res.status}`);
  }

  async function build(client: Client, from: string, to: string, language = "en") {
    const res = await client["shopping-list"].$put(
      { json: { from, to } },
      { headers: { "Accept-Language": language } },
    );
    if (res.status !== 200) throw new Error(`Building failed: ${res.status}`);
    return res.json();
  }

  async function stored(client: Client, language = "en") {
    const res = await client["shopping-list"].$get(
      {},
      { headers: { "Accept-Language": language } },
    );
    if (res.status !== 200) throw new Error(`Loading failed: ${res.status}`);
    return (await res.json()).shoppingList;
  }

  it("sums each Product over the range, scaled by Planned Meal Servings, and stores the list", async () => {
    const onion = await product("Onion", { pieceWeightG: 150 });
    const client = await newHousehold();
    const soup = await createRecipe(client, 2, [
      { name: "Onion", productId: onion.id, quantity: { amount: 1, unit: "pcs" } },
      { name: "Grandma's spice mix", quantity: { amount: 1, unit: "tsp" } },
    ]);
    const stew = await createRecipe(client, 4, [
      { name: "Onion", productId: onion.id, quantity: { amount: 200, unit: "g" } },
    ]);
    await plan(client, soup, "2026-12-02", 4); // 2 onions
    await plan(client, stew, "2026-12-03"); // 200 g
    await plan(client, stew, "2026-12-05"); // outside the range

    expect(await stored(client)).toBeNull();
    const list = await build(client, "2026-12-02", "2026-12-04");

    expect(list).toMatchObject({ from: "2026-12-02", to: "2026-12-04" });
    expect(list.items).toEqual([
      {
        id: expect.any(String),
        kind: "product",
        name: onion.name,
        productId: onion.id,
        quantity: { amount: 500, unit: "g" },
        approximate: true,
        pieces: expect.closeTo(3.33, 2),
      },
      {
        id: expect.any(String),
        kind: "unmatched",
        name: "Grandma's spice mix",
        productId: null,
        quantity: { amount: 2, unit: "tsp" },
        approximate: false,
        pieces: null,
      },
    ]);
    expect(await stored(client)).toEqual(list);
  });

  it("replaces the stored list when built again", async () => {
    const client = await newHousehold();
    const recipe = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
    await plan(client, recipe, "2026-12-02");
    await build(client, "2026-12-02", "2026-12-02");

    const again = await build(client, "2026-12-10", "2026-12-16");

    expect(again).toMatchObject({ from: "2026-12-10", to: "2026-12-16", items: [] });
    expect(await stored(client)).toEqual(again);
  });

  it("names Products in the UI language", async () => {
    const dill = await product("Dill");
    await api.db
      .insert(schema.productNames)
      .values({ productId: dill.id, language: "ru", name: "Укроп" });
    const client = await newHousehold();
    const recipe = await createRecipe(client, 1, [
      { name: "Dill", productId: dill.id, quantity: { amount: 10, unit: "g" } },
    ]);
    await plan(client, recipe, "2026-12-02");
    await build(client, "2026-12-02", "2026-12-02");

    expect((await stored(client, "ru"))?.items.map((i) => i.name)).toEqual(["Укроп"]);
    expect((await stored(client, "en"))?.items.map((i) => i.name)).toEqual([dill.name]);
  });

  it("keeps each Household's list to itself", async () => {
    const mine = await newHousehold();
    const theirs = await newHousehold();
    const recipe = await createRecipe(theirs, 1, [{ name: "Salt", quantity: null }]);
    await plan(theirs, recipe, "2026-12-02");
    await build(theirs, "2026-12-02", "2026-12-02");

    expect(await stored(mine)).toBeNull();
    expect((await build(mine, "2026-12-02", "2026-12-02")).items).toEqual([]);
    expect((await stored(theirs))?.items).toHaveLength(1);
  });

  it("rejects a bad range and requires a session", async () => {
    const client = await newHousehold();

    const backwards = await client["shopping-list"].$put({
      json: { from: "2026-12-05", to: "2026-12-01" },
    });
    expect(backwards.status).toBe(400);
    const tooLong = await client["shopping-list"].$put({
      json: { from: "2026-01-01", to: "2026-12-31" },
    });
    expect(tooLong.status).toBe(400);
    expect((await api.client["shopping-list"].$get()).status).toBe(401);
  });
});
