import { schema } from "@foodie/db";
import type { Quantity, StoreSection } from "@foodie/shared";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Shopping List (real Postgres)", () => {
  async function newHousehold() {
    return api.clientFor(await api.signInAsGuest());
  }
  type Client = Awaited<ReturnType<typeof newHousehold>>;

  /** A Product of its own, so other tests' Product searches don't find it. */
  async function product(
    name: string,
    facts: { pieceWeightG?: number; storeSection?: StoreSection; pantryStaple?: boolean } = {},
  ) {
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
    const id = crypto.randomUUID();
    const res = await client["meal-plan"]["planned-meals"].$post({
      json: { id, date, mealSlotId: slot.id, recipeId, servings },
    });
    if (res.status !== 201) throw new Error(`Planning failed: ${res.status}`);
    return id;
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
    const onion = await product("Onion", { pieceWeightG: 150, storeSection: "produce" });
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
        storeSection: "produce",
        pantryStaple: false,
        bought: false,
      },
      {
        id: expect.any(String),
        kind: "unmatched",
        name: "Grandma's spice mix",
        productId: null,
        quantity: { amount: 2, unit: "tsp" },
        approximate: false,
        pieces: null,
        storeSection: "other",
        pantryStaple: false,
        bought: false,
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

  async function markStaple(
    client: Client,
    productId: string,
    pantryStaple: boolean,
    changedAt = new Date().toISOString(),
  ) {
    return client["pantry-staples"][":productId"].$put({
      param: { productId },
      json: { pantryStaple, changedAt },
    });
  }

  it("gives each item its Product's Store Section and Pantry Staple default", async () => {
    const salt = await product("Salt", { storeSection: "spices", pantryStaple: true });
    const milk = await product("Milk", { storeSection: "dairy" });
    const client = await newHousehold();
    const recipe = await createRecipe(client, 1, [
      { name: "Salt", productId: salt.id, quantity: null },
      { name: "Milk", productId: milk.id, quantity: { amount: 200, unit: "ml" } },
      { name: "Love", quantity: null },
    ]);
    await plan(client, recipe, "2026-12-02");

    const list = await build(client, "2026-12-02", "2026-12-02");

    expect(
      list.items.map(({ name, storeSection, pantryStaple }) => ({
        name,
        storeSection,
        pantryStaple,
      })),
    ).toEqual([
      { name: salt.name, storeSection: "spices", pantryStaple: true },
      { name: milk.name, storeSection: "dairy", pantryStaple: false },
      { name: "Love", storeSection: "other", pantryStaple: false },
    ]);
  });

  it("lets the Household mark and unmark Pantry Staples over the default, latest edit winning", async () => {
    const salt = await product("Salt", { storeSection: "spices", pantryStaple: true });
    const milk = await product("Milk", { storeSection: "dairy" });
    const client = await newHousehold();
    const other = await newHousehold();
    for (const household of [client, other]) {
      const recipe = await createRecipe(household, 1, [
        { name: "Salt", productId: salt.id, quantity: null },
        { name: "Milk", productId: milk.id, quantity: null },
      ]);
      await plan(household, recipe, "2026-12-02");
      await build(household, "2026-12-02", "2026-12-02");
    }
    const staples = async (household: Client) =>
      (await stored(household))?.items.map((i) => i.pantryStaple);

    const unmark = await markStaple(client, salt.id, false, "2026-12-02T10:00:00Z");
    expect(unmark.status).toBe(200);
    expect(await unmark.json()).toEqual({ productId: salt.id, pantryStaple: false });
    expect((await markStaple(client, milk.id, true, "2026-12-02T10:00:00Z")).status).toBe(200);
    expect(await staples(client)).toEqual([false, true]);

    // An older edit (e.g. queued offline on another device) changes nothing.
    const older = await markStaple(client, salt.id, true, "2026-12-02T09:00:00Z");
    expect(await older.json()).toEqual({ productId: salt.id, pantryStaple: false });
    expect(await staples(client)).toEqual([false, true]);

    // A mark stays with its Household and survives a rebuild.
    expect(await staples(other)).toEqual([true, false]);
    await build(client, "2026-12-02", "2026-12-02");
    expect(await staples(client)).toEqual([false, true]);
  });

  it("answers 404 for an unknown Product and 400 for a bad edit", async () => {
    const client = await newHousehold();
    expect((await markStaple(client, crypto.randomUUID(), true)).status).toBe(404);
    expect((await markStaple(client, "not-a-uuid", true)).status).toBe(404);
    const bad = await client["pantry-staples"][":productId"].$put({
      param: { productId: crypto.randomUUID() },
      json: { pantryStaple: true, changedAt: "yesterday" },
    });
    expect(bad.status).toBe(400);
  });

  /** A built list with one Shopping Item ("Salt"), and that item's id. */
  async function listWithSalt(client: Client) {
    const recipe = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
    await plan(client, recipe, "2026-12-02");
    const [item] = (await build(client, "2026-12-02", "2026-12-02")).items;
    if (!item) throw new Error("no Shopping Item");
    return item.id;
  }

  async function check(client: Client, id: string, bought: boolean, changedAt: string) {
    return client["shopping-list"].items[":id"].bought.$put({
      param: { id },
      json: { bought, changedAt },
    });
  }

  const boughtOf = async (client: Client) => (await stored(client))?.items.map((i) => i.bought);

  it("checks an item off as bought and unchecks it", async () => {
    const client = await newHousehold();
    const id = await listWithSalt(client);

    const checked = await check(client, id, true, "2026-12-02T10:00:00Z");
    expect(checked.status).toBe(200);
    expect(await checked.json()).toEqual({ bought: true });
    expect(await boughtOf(client)).toEqual([true]);

    await check(client, id, false, "2026-12-02T10:01:00Z");
    expect(await boughtOf(client)).toEqual([false]);
  });

  it("keeps the latest checkmark by device time, whatever order the edits arrive in", async () => {
    const client = await newHousehold();
    const id = await listWithSalt(client);

    await check(client, id, true, "2026-12-02T10:05:00Z");
    // Queued offline on another device earlier, arriving later: ignored, the winner is returned.
    const older = await check(client, id, false, "2026-12-02T10:00:00Z");
    expect(await older.json()).toEqual({ bought: true });
    expect(await boughtOf(client)).toEqual([true]);
  });

  it("counts a checkmark from the future as now", async () => {
    const client = await newHousehold();
    const id = await listWithSalt(client);

    await check(client, id, true, "2999-01-01T00:00:00Z");
    await check(client, id, false, new Date().toISOString());

    expect(await boughtOf(client)).toEqual([false]);
  });

  it("answers 404 for an item of another Household or of a list built for other dates", async () => {
    const mine = await newHousehold();
    const theirs = await newHousehold();
    const id = await listWithSalt(theirs);

    expect((await check(mine, id, true, "2026-12-02T10:00:00Z")).status).toBe(404);
    expect((await check(mine, "not-a-uuid", true, "2026-12-02T10:00:00Z")).status).toBe(404);
    expect(await boughtOf(theirs)).toEqual([false]);

    await build(theirs, "2026-12-01", "2026-12-02");
    expect((await check(theirs, id, true, "2026-12-02T10:00:00Z")).status).toBe(404);
  });

  it("rejects a checkmark without a valid changedAt", async () => {
    const client = await newHousehold();
    const id = await listWithSalt(client);

    const res = await client["shopping-list"].items[":id"].bought.$put({
      param: { id },
      json: { bought: true, changedAt: "yesterday" },
    });
    expect(res.status).toBe(400);
  });

  async function addManual(client: Client, name: string, id: string = crypto.randomUUID()) {
    const res = await client["shopping-list"].items.$post({
      json: { id, name, changedAt: new Date().toISOString() },
    });
    return { res, id };
  }

  async function rename(client: Client, id: string, name: string, changedAt: string) {
    return client["shopping-list"].items[":id"].$patch({
      param: { id },
      json: { name, changedAt },
    });
  }

  it("adds manual items after the built ones and keeps them when the list is built again", async () => {
    const client = await newHousehold();
    const recipe = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
    await plan(client, recipe, "2026-12-02");
    await build(client, "2026-12-02", "2026-12-02");

    const towels = await addManual(client, "  Paper towels  ");
    expect(towels.res.status).toBe(201);
    expect(await towels.res.json()).toEqual({
      id: towels.id,
      kind: "manual",
      name: "Paper towels",
      productId: null,
      quantity: null,
      approximate: false,
      pieces: null,
      storeSection: "other",
      pantryStaple: false,
      bought: false,
    });
    // Sent twice (a retry from the offline queue): still one item.
    expect((await addManual(client, "Paper towels", towels.id)).res.status).toBe(200);
    await addManual(client, "Batteries");
    expect((await stored(client))?.items.map((i) => [i.kind, i.name])).toEqual([
      ["unmatched", "Salt"],
      ["manual", "Paper towels"],
      ["manual", "Batteries"],
    ]);

    const again = await build(client, "2026-12-10", "2026-12-10");
    expect(again.items.map((i) => [i.kind, i.name])).toEqual([
      ["manual", "Paper towels"],
      ["manual", "Batteries"],
    ]);
    expect(again.items[0]?.id).toBe(towels.id);
  });

  it("renames a manual item, the latest edit winning", async () => {
    const client = await newHousehold();
    await build(client, "2026-12-02", "2026-12-02");
    const { id } = await addManual(client, "Towels");

    // Added just now; a rename dated in the future counts as now, so it is the latest.
    const later = new Date(Date.now() + 60_000).toISOString();
    const renamed = await rename(client, id, "Paper towels", later);
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ name: "Paper towels" });

    const older = await rename(client, id, "Napkins", "2026-01-01T09:00:00Z");
    expect(await older.json()).toEqual({ name: "Paper towels" });
    expect((await stored(client))?.items.map((i) => i.name)).toEqual(["Paper towels"]);
  });

  it("removes a manual item, also when sent twice, but never a built one", async () => {
    const client = await newHousehold();
    const recipe = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
    await plan(client, recipe, "2026-12-02");
    const [salt] = (await build(client, "2026-12-02", "2026-12-02")).items;
    if (!salt) throw new Error("no Shopping Item");
    const { id } = await addManual(client, "Towels");

    const remove = (itemId: string) =>
      client["shopping-list"].items[":id"].$delete({ param: { id: itemId } });
    expect((await remove(id)).status).toBe(204);
    expect((await remove(id)).status).toBe(204);
    expect((await remove(salt.id)).status).toBe(204);
    expect((await rename(client, salt.id, "Sea salt", new Date().toISOString())).status).toBe(404);

    expect((await stored(client))?.items.map((i) => i.name)).toEqual(["Salt"]);
  });

  it("needs a built list, a name, and keeps manual items to their Household", async () => {
    const client = await newHousehold();
    expect((await addManual(client, "Towels")).res.status).toBe(404);

    await build(client, "2026-12-02", "2026-12-02");
    expect((await addManual(client, "   ")).res.status).toBe(400);
    expect((await addManual(client, "x".repeat(201))).res.status).toBe(400);
    const { id } = await addManual(client, "Towels");

    const other = await newHousehold();
    await build(other, "2026-12-02", "2026-12-02");
    expect((await addManual(other, "Towels", id)).res.status).toBe(404);
    expect((await rename(other, id, "Mine", new Date().toISOString())).status).toBe(404);
    await other["shopping-list"].items[":id"].$delete({ param: { id } });
    expect((await stored(client))?.items.map((i) => i.name)).toEqual(["Towels"]);
    expect((await stored(other))?.items).toEqual([]);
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

  describe("rebuilds when the Meal Plan changes", () => {
    async function change(client: Client, id: string, edit: { servings?: number; date?: string }) {
      const res = await client["meal-plan"]["planned-meals"][":id"].$patch({
        param: { id },
        json: { ...edit, changedAt: new Date().toISOString() },
      });
      if (res.status !== 200) throw new Error(`Changing failed: ${res.status}`);
    }

    async function unplan(client: Client, id: string) {
      const res = await client["meal-plan"]["planned-meals"][":id"].$delete({ param: { id } });
      if (res.status !== 204) throw new Error(`Removing failed: ${res.status}`);
    }

    /** Each item as name, amount and bought, in the stored order. */
    async function lines(client: Client) {
      return (await stored(client))?.items.map((i) => [i.name, i.quantity?.amount, i.bought]);
    }

    async function itemId(client: Client, name: string) {
      const item = (await stored(client))?.items.find((i) => i.name === name);
      if (!item) throw new Error(`no ${name}`);
      return item.id;
    }

    /** A list for 2026-12-02..04 with a checked "Salt" and a manual "Towels". */
    async function checkedList(client: Client) {
      const salty = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
      await plan(client, salty, "2026-12-02");
      await build(client, "2026-12-02", "2026-12-04");
      await check(client, await itemId(client, "Salt"), true, new Date().toISOString());
      await addManual(client, "Towels");
    }

    it("after adding a Planned Meal in its range, keeping manual items and checkmarks", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const saltId = await itemId(client, "Salt");
      const soup = await createRecipe(client, 1, [
        { name: "Spice mix", quantity: { amount: 1, unit: "tsp" } },
      ]);

      await plan(client, soup, "2026-12-03");

      expect(await lines(client)).toEqual([
        ["Salt", undefined, true],
        ["Spice mix", 1, false],
        ["Towels", undefined, false],
      ]);
      expect(await itemId(client, "Salt")).toBe(saltId);
    });

    it("not after a change outside its range", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const before = await stored(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);

      await plan(client, soup, "2026-12-05");

      expect(await stored(client)).toEqual(before);
    });

    it("after changing Servings: a checked item that grew is unchecked, one that shrank stays", async () => {
      const client = await newHousehold();
      const soup = await createRecipe(client, 1, [
        { name: "Spice mix", quantity: { amount: 1, unit: "tsp" } },
      ]);
      const meal = await plan(client, soup, "2026-12-02");
      await build(client, "2026-12-02", "2026-12-04");
      const id = await itemId(client, "Spice mix");
      await check(client, id, true, new Date().toISOString());

      await change(client, meal, { servings: 3 });
      expect(await lines(client)).toEqual([["Spice mix", 3, false]]);

      await check(client, id, true, new Date().toISOString());
      await change(client, meal, { servings: 2 });
      expect(await lines(client)).toEqual([["Spice mix", 2, true]]);
      expect(await itemId(client, "Spice mix")).toBe(id);
    });

    it("after moving a Planned Meal out of its range and after removing one", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      const meal = await plan(client, soup, "2026-12-03");
      const other = await plan(client, soup, "2026-12-04");
      expect(await lines(client)).toContainEqual(["Pepper", undefined, false]);

      await change(client, meal, { date: "2026-12-10" });
      expect(await lines(client)).toContainEqual(["Pepper", undefined, false]);
      await unplan(client, other);

      expect(await lines(client)).toEqual([
        ["Salt", undefined, true],
        ["Towels", undefined, false],
      ]);
    });

    it("keeps item ids, so a checkmark queued before the rebuild still lands", async () => {
      const client = await newHousehold();
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      await plan(client, soup, "2026-12-02");
      await build(client, "2026-12-02", "2026-12-04");
      const id = await itemId(client, "Pepper");
      const tappedAt = new Date().toISOString();

      const salty = await createRecipe(client, 1, [{ name: "Salt", quantity: null }]);
      await plan(client, salty, "2026-12-03");
      const late = await check(client, id, true, tappedAt);

      expect(late.status).toBe(200);
      expect(await lines(client)).toEqual([
        ["Pepper", undefined, true],
        ["Salt", undefined, false],
      ]);
    });

    it("after removing a Meal Slot with its Planned Meals and after applying a Plan Template", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      await plan(client, soup, "2026-12-03");
      const saved = await client["plan-templates"].$post({
        json: { name: "Soup day", from: "2026-12-03", to: "2026-12-03" },
      });
      if (saved.status !== 201) throw new Error(`Saving failed: ${saved.status}`);
      const template = await saved.json();

      const added = await client["meal-slots"].$post({ json: { name: "Snack" } });
      if (added.status !== 201) throw new Error(`Adding a slot failed: ${added.status}`);
      const snack = await added.json();
      const res = await client["meal-plan"]["planned-meals"].$post({
        json: { id: crypto.randomUUID(), date: "2026-12-04", mealSlotId: snack.id, recipeId: soup },
      });
      expect(res.status).toBe(201);
      expect((await lines(client))?.filter(([name]) => name === "Pepper")).toHaveLength(2);

      const removed = await client["meal-slots"][":id"].$delete({
        param: { id: snack.id },
        query: { plannedMeals: "delete" },
      });
      expect(removed.status).toBe(204);
      expect((await lines(client))?.filter(([name]) => name === "Pepper")).toHaveLength(1);

      const applied = await client["plan-templates"][":id"].apply.$post({
        param: { id: template.id },
        json: { start: "2026-12-04", mode: "add" },
      });
      expect(applied.status).toBe(200);
      expect((await lines(client))?.filter(([name]) => name === "Pepper")).toHaveLength(2);
    });

    it("after deleting a Personal Recipe that was planned in its range", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      await plan(client, soup, "2026-12-03");
      expect(await lines(client)).toContainEqual(["Pepper", undefined, false]);

      const res = await client.recipes[":id"].$delete({ param: { id: soup } });

      expect(res.status).toBe(204);
      expect(await lines(client)).toEqual([
        ["Salt", undefined, true],
        ["Towels", undefined, false],
      ]);
    });

    /**
     * Makes the database refuse every rebuild of the Household's Shopping List (a rebuild always
     * updates its row), as a failing write would. Returns the undo.
     */
    async function failRebuilds(client: Client) {
      const me = await client.me.$get();
      if (me.status !== 200) throw new Error(`Loading me failed: ${me.status}`);
      const householdId = (await me.json()).household.id;
      const name = `fail_rebuild_${householdId.replaceAll("-", "_")}`;
      await api.db.execute(
        sql.raw(
          `create function ${name}() returns trigger language plpgsql as $$ begin raise exception 'rebuild refused'; end $$`,
        ),
      );
      await api.db.execute(
        sql.raw(
          `create trigger ${name} before update on shopping_lists for each row when (old.household_id = '${householdId}') execute function ${name}()`,
        ),
      );
      return () => api.db.execute(sql.raw(`drop function ${name}() cascade`));
    }

    it("together with the Meal Plan change: a failed rebuild leaves the Planned Meal unchanged", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      const meal = await plan(client, soup, "2026-12-03");
      const before = await stored(client);
      const mealPlan = async () => {
        const res = await client["meal-plan"].$get({
          query: { from: "2026-12-01", to: "2026-12-10" },
        });
        if (res.status !== 200) throw new Error(`Listing failed: ${res.status}`);
        return res.json();
      };
      const { mealSlots, plannedMeals: plannedBefore } = await mealPlan();
      const [slot] = mealSlots;
      if (!slot) throw new Error("no Meal Slot");
      const restore = await failRebuilds(client);
      try {
        const added = await client["meal-plan"]["planned-meals"].$post({
          json: {
            id: crypto.randomUUID(),
            date: "2026-12-04",
            mealSlotId: slot.id,
            recipeId: soup,
          },
        });
        const changed = await client["meal-plan"]["planned-meals"][":id"].$patch({
          param: { id: meal },
          json: { servings: 3, changedAt: new Date().toISOString() },
        });
        const removed = await client["meal-plan"]["planned-meals"][":id"].$delete({
          param: { id: meal },
        });

        expect([added.status, changed.status, removed.status]).toEqual([500, 500, 500]);
        expect((await mealPlan()).plannedMeals).toEqual(plannedBefore);
        expect(await stored(client)).toEqual(before);
      } finally {
        await restore();
      }
    });

    it("not after a change that a later edit already beat", async () => {
      const client = await newHousehold();
      await checkedList(client);
      const soup = await createRecipe(client, 1, [{ name: "Pepper", quantity: null }]);
      const meal = await plan(client, soup, "2026-12-03");
      const madeAt = new Date();
      await change(client, meal, { servings: 2 });
      const restore = await failRebuilds(client);
      try {
        const stale = await client["meal-plan"]["planned-meals"][":id"].$patch({
          param: { id: meal },
          json: { servings: 5, changedAt: new Date(madeAt.getTime() - 60_000).toISOString() },
        });

        // Answered with the stored Planned Meal; no rebuild was tried, so none failed.
        expect(stale.status).toBe(200);
        expect(await stale.json()).toMatchObject({ id: meal, servings: 2 });
      } finally {
        await restore();
      }
    });
  });
});
