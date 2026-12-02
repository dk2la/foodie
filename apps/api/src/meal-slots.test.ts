import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Meal Slots (real Postgres)", () => {
  async function newHousehold() {
    return api.clientFor(await api.signInAsGuest());
  }

  type Client = Awaited<ReturnType<typeof newHousehold>>;

  async function mealPlan(client: Client, from = "2026-12-01", to = "2026-12-07") {
    const res = await client["meal-plan"].$get({ query: { from, to } });
    if (res.status !== 200) throw new Error(`Reading the Meal Plan failed: ${res.status}`);
    return res.json();
  }

  /** The Household's Meal Slots in order, as [breakfast, lunch, dinner, snack] for a new one. */
  async function slots(client: Client) {
    const ids = (await mealPlan(client)).mealSlots.map((s) => s.id);
    const [breakfast, lunch, dinner, snack] = ids;
    if (!breakfast || !lunch || !dinner || !snack) throw new Error("Expected 4 Meal Slots");
    return { ids, breakfast, lunch, dinner, snack };
  }

  async function createRecipe(client: Client, title: string) {
    const res = await client.recipes.$post({
      json: {
        title,
        servings: 2,
        ingredientGroups: [
          { name: null, ingredients: [{ key: "oats", name: "Oats", quantity: null }] },
        ],
        steps: [{ text: "Cook." }],
      },
    });
    if (res.status !== 201) throw new Error(`Creating a recipe failed: ${res.status}`);
    return (await res.json()).id;
  }

  async function plan(client: Client, mealSlotId: string, date: string, title: string) {
    const recipeId = await createRecipe(client, title);
    const res = await client["meal-plan"]["planned-meals"].$post({
      json: { id: crypto.randomUUID(), date, mealSlotId, recipeId },
    });
    if (res.status !== 201) throw new Error(`Planning failed: ${res.status}`);
  }

  const remove = (
    client: Client,
    id: string,
    query: { plannedMeals?: "delete" | "move"; to?: string } = {},
  ) => client["meal-slots"][":id"].$delete({ param: { id }, query });

  it("renames a Meal Slot, default ones included, keeping its default name", async () => {
    const client = await newHousehold();
    const { breakfast } = await slots(client);

    const res = await client["meal-slots"][":id"].$patch({
      param: { id: breakfast },
      json: { name: "  Early breakfast " },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: breakfast,
      name: "Early breakfast",
      defaultName: "breakfast",
      position: 0,
    });
    expect((await mealPlan(client)).mealSlots[0]?.name).toBe("Early breakfast");
  });

  it("adds a Meal Slot after the last one", async () => {
    const client = await newHousehold();

    const res = await client["meal-slots"].$post({ json: { name: "Second dinner" } });

    if (res.status !== 201) throw new Error(`Adding failed: ${res.status}`);
    const added = await res.json();
    expect(added).toMatchObject({ name: "Second dinner", defaultName: null, position: 4 });
    expect((await mealPlan(client)).mealSlots.map((s) => s.id).at(-1)).toBe(added.id);
  });

  it("reorders the Meal Slots", async () => {
    const client = await newHousehold();
    const { breakfast, lunch, dinner, snack } = await slots(client);
    const order = [snack, breakfast, dinner, lunch];

    const res = await client["meal-slots"].order.$put({ json: { ids: order } });

    if (res.status !== 200) throw new Error(`Reordering failed: ${res.status}`);
    expect((await res.json()).mealSlots.map((s) => [s.id, s.position])).toEqual(
      order.map((id, i) => [id, i]),
    );
    expect((await mealPlan(client)).mealSlots.map((s) => s.id)).toEqual(order);
  });

  it("refuses an order that isn't exactly the Household's Meal Slots", async () => {
    const client = await newHousehold();
    const { ids, breakfast } = await slots(client);

    const missing = await client["meal-slots"].order.$put({ json: { ids: ids.slice(1) } });
    const repeated = await client["meal-slots"].order.$put({
      json: { ids: [...ids.slice(1), breakfast, breakfast] },
    });
    const foreign = await client["meal-slots"].order.$put({
      json: { ids: [...ids.slice(1), crypto.randomUUID()] },
    });

    expect([missing.status, repeated.status, foreign.status]).toEqual([400, 400, 400]);
    expect((await mealPlan(client)).mealSlots.map((s) => s.id)).toEqual(ids);
  });

  it("removes an empty Meal Slot without asking", async () => {
    const client = await newHousehold();
    const { snack, ids } = await slots(client);

    expect((await remove(client, snack)).status).toBe(204);

    expect((await mealPlan(client)).mealSlots.map((s) => s.id)).toEqual(ids.slice(0, 3));
  });

  it("asks what to do with the Planned Meals of a Meal Slot being removed", async () => {
    const client = await newHousehold();
    const { lunch, ids } = await slots(client);
    await plan(client, lunch, "2026-12-02", "Soup");
    // Planned Meals outside the week the app shows count too.
    await plan(client, lunch, "2027-03-01", "Salad");

    const res = await remove(client, lunch);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "meal slot has planned meals", plannedMeals: 2 });
    expect((await mealPlan(client)).mealSlots.map((s) => s.id)).toEqual(ids);
  });

  it("removes a Meal Slot with its Planned Meals when asked to delete them", async () => {
    const client = await newHousehold();
    const { lunch, dinner } = await slots(client);
    await plan(client, lunch, "2026-12-02", "Soup");
    await plan(client, dinner, "2026-12-02", "Stew");

    expect((await remove(client, lunch, { plannedMeals: "delete" })).status).toBe(204);

    const { mealSlots, plannedMeals } = await mealPlan(client);
    expect(mealSlots.map((s) => s.id)).not.toContain(lunch);
    expect(plannedMeals.map((m) => m.recipe.title)).toEqual(["Stew"]);
  });

  it("moves the Planned Meals to the end of another Meal Slot on their date", async () => {
    const client = await newHousehold();
    const { lunch, dinner } = await slots(client);
    await plan(client, dinner, "2026-12-02", "Stew");
    await plan(client, lunch, "2026-12-02", "Soup");
    await plan(client, lunch, "2026-12-02", "Bread");
    await plan(client, lunch, "2026-12-03", "Salad");

    expect((await remove(client, lunch, { plannedMeals: "move", to: dinner })).status).toBe(204);

    const { plannedMeals } = await mealPlan(client);
    expect(plannedMeals.map((m) => [m.date, m.mealSlotId, m.position, m.recipe.title])).toEqual([
      ["2026-12-02", dinner, 0, "Stew"],
      ["2026-12-02", dinner, 1, "Soup"],
      ["2026-12-02", dinner, 2, "Bread"],
      ["2026-12-03", dinner, 0, "Salad"],
    ]);
  });

  it("keeps the last Meal Slot and refuses a bad move target", async () => {
    const client = await newHousehold();
    const { breakfast, lunch, dinner, snack } = await slots(client);
    await plan(client, breakfast, "2026-12-02", "Porridge");

    const toItself = await remove(client, breakfast, { plannedMeals: "move", to: breakfast });
    const toNowhere = await remove(client, breakfast, {
      plannedMeals: "move",
      to: crypto.randomUUID(),
    });
    const moveWithoutTarget = await remove(client, breakfast, { plannedMeals: "move" });
    expect([toItself.status, toNowhere.status, moveWithoutTarget.status]).toEqual([400, 400, 400]);

    for (const id of [lunch, dinner, snack]) expect((await remove(client, id)).status).toBe(204);
    const last = await remove(client, breakfast, { plannedMeals: "delete" });
    expect(last.status).toBe(409);
    expect(await last.json()).toEqual({ error: "last meal slot" });
    expect((await mealPlan(client)).plannedMeals).toHaveLength(1);
  });

  it("rejects a blank or too long name", async () => {
    const client = await newHousehold();
    const { breakfast } = await slots(client);

    const blank = await client["meal-slots"].$post({ json: { name: "   " } });
    const tooLong = await client["meal-slots"][":id"].$patch({
      param: { id: breakfast },
      json: { name: "x".repeat(41) },
    });

    expect([blank.status, tooLong.status]).toEqual([400, 400]);
  });

  it("scopes Meal Slots to the Household and requires a session", async () => {
    const mine = await newHousehold();
    const theirs = await newHousehold();
    const their = await slots(theirs);
    const my = await slots(mine);
    await plan(theirs, their.lunch, "2026-12-02", "Their soup");

    const rename = await mine["meal-slots"][":id"].$patch({
      param: { id: their.lunch },
      json: { name: "Mine now" },
    });
    expect(rename.status).toBe(404);
    expect((await remove(mine, their.lunch, { plannedMeals: "delete" })).status).toBe(404);
    // Their Meal Slot can't be a move target nor part of my order.
    expect((await remove(mine, my.lunch, { plannedMeals: "move", to: their.dinner })).status).toBe(
      400,
    );
    const order = await mine["meal-slots"].order.$put({
      json: { ids: [...my.ids.slice(1), their.breakfast] },
    });
    expect(order.status).toBe(400);
    // My new Meal Slot goes after mine only.
    const added = await mine["meal-slots"].$post({ json: { name: "Supper" } });
    expect(await added.json()).toMatchObject({ position: 4 });

    const theirPlan = await mealPlan(theirs);
    expect(theirPlan.mealSlots.map((s) => [s.id, s.name])).toEqual(
      their.ids.map((id) => [id, null]),
    );
    expect(theirPlan.plannedMeals.map((m) => m.recipe.title)).toEqual(["Their soup"]);

    expect((await api.client["meal-slots"].$post({ json: { name: "Supper" } })).status).toBe(401);
    expect(
      (await api.client["meal-slots"][":id"].$delete({ param: { id: my.lunch }, query: {} }))
        .status,
    ).toBe(401);
  });
});
