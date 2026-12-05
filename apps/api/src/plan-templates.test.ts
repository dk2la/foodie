import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Plan Templates (real Postgres)", () => {
  async function newHousehold() {
    return api.clientFor(await api.signInAsGuest());
  }

  type Client = Awaited<ReturnType<typeof newHousehold>>;

  async function mealPlan(client: Client, from: string, to: string) {
    const res = await client["meal-plan"].$get({ query: { from, to } });
    if (res.status !== 200) throw new Error(`Reading the Meal Plan failed: ${res.status}`);
    return res.json();
  }

  /** The Household's Meal Slots in order, as [breakfast, lunch, dinner, snack] for a new one. */
  async function slots(client: Client) {
    const [breakfast, lunch, dinner, snack] = (
      await mealPlan(client, "2026-12-01", "2026-12-01")
    ).mealSlots.map((s) => s.id);
    if (!breakfast || !lunch || !dinner || !snack) throw new Error("Expected 4 Meal Slots");
    return { breakfast, lunch, dinner, snack };
  }

  async function plan(
    client: Client,
    mealSlotId: string,
    date: string,
    title: string,
    servings?: number,
  ) {
    const created = await client.recipes.$post({
      json: {
        title,
        servings: 2,
        ingredientGroups: [
          { name: null, ingredients: [{ key: "oats", name: "Oats", quantity: null }] },
        ],
        steps: [{ text: "Cook." }],
      },
    });
    if (created.status !== 201) throw new Error(`Creating a recipe failed: ${created.status}`);
    const recipeId = (await created.json()).id;
    const res = await client["meal-plan"]["planned-meals"].$post({
      json: { id: crypto.randomUUID(), date, mealSlotId, recipeId, servings },
    });
    if (res.status !== 201) throw new Error(`Planning failed: ${res.status}`);
    return recipeId;
  }

  async function save(client: Client, name: string, from: string, to: string) {
    const res = await client["plan-templates"].$post({ json: { name, from, to } });
    if (res.status !== 201) throw new Error(`Saving a template failed: ${res.status}`);
    return res.json();
  }

  function apply(client: Client, id: string, start: string, mode: "add" | "replace") {
    return client["plan-templates"][":id"].apply.$post({ param: { id }, json: { start, mode } });
  }

  /** The Planned Meals from `from` to `to` as "date slot title×servings", in order. */
  async function planned(client: Client, from: string, to: string) {
    const { mealSlots, plannedMeals } = await mealPlan(client, from, to);
    const slotIndex = new Map(mealSlots.map((s, i) => [s.id, i]));
    return plannedMeals
      .map((m) => ({ ...m, slot: slotIndex.get(m.mealSlotId) ?? -1 }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot || a.position - b.position)
      .map((m) => `${m.date} ${m.slot} ${m.recipe.title}×${m.servings}`);
  }

  it("saves a date range as a named template without dates and lists it", async () => {
    const client = await newHousehold();
    const { breakfast, dinner } = await slots(client);
    await plan(client, breakfast, "2026-12-07", "Porridge", 3);
    await plan(client, dinner, "2026-12-09", "Soup");
    await plan(client, dinner, "2026-12-14", "Outside the range");

    const saved = await save(client, "  Week A ", "2026-12-07", "2026-12-13");

    expect(saved).toEqual({ id: expect.any(String), name: "Week A", days: 7, meals: 2 });
    const res = await client["plan-templates"].$get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ planTemplates: [saved] });
  });

  it("refuses to save a range with nothing planned, or a bad range or name", async () => {
    const client = await newHousehold();

    const empty = await client["plan-templates"].$post({
      json: { name: "Empty", from: "2026-12-07", to: "2026-12-13" },
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "nothing planned" });

    for (const json of [
      { name: "Reversed", from: "2026-12-13", to: "2026-12-07" },
      { name: "Too long", from: "2026-01-01", to: "2026-12-31" },
      { name: " ", from: "2026-12-07", to: "2026-12-13" },
    ]) {
      expect((await client["plan-templates"].$post({ json })).status).toBe(400);
    }
    expect(await (await client["plan-templates"].$get()).json()).toEqual({ planTemplates: [] });
  });

  it("applies a template to a start date, keeping days, Meal Slots, Servings and order", async () => {
    const client = await newHousehold();
    const { breakfast, dinner } = await slots(client);
    await plan(client, breakfast, "2026-12-07", "Porridge", 3);
    await plan(client, breakfast, "2026-12-07", "Toast");
    await plan(client, dinner, "2026-12-09", "Soup");
    const template = await save(client, "Week A", "2026-12-07", "2026-12-13");

    const res = await apply(client, template.id, "2026-12-21", "add");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ from: "2026-12-21", to: "2026-12-27", added: 3 });
    expect(await planned(client, "2026-12-21", "2026-12-27")).toEqual([
      "2026-12-21 0 Porridge×3",
      "2026-12-21 0 Toast×2",
      "2026-12-23 2 Soup×2",
    ]);
    // The source dates are untouched.
    expect(await planned(client, "2026-12-07", "2026-12-13")).toHaveLength(3);
  });

  it("adds after what is already planned, or replaces everything on the template's days", async () => {
    const client = await newHousehold();
    const { breakfast, lunch } = await slots(client);
    await plan(client, breakfast, "2026-12-07", "Porridge");
    await plan(client, breakfast, "2026-12-08", "Empty day after");
    const template = await save(client, "Two days", "2026-12-07", "2026-12-08");
    await plan(client, breakfast, "2026-12-14", "Eggs");
    await plan(client, lunch, "2026-12-15", "Salad");
    await plan(client, lunch, "2026-12-16", "After the range");

    await apply(client, template.id, "2026-12-14", "add");
    expect(await planned(client, "2026-12-14", "2026-12-16")).toEqual([
      "2026-12-14 0 Eggs×2",
      "2026-12-14 0 Porridge×2",
      "2026-12-15 0 Empty day after×2",
      "2026-12-15 1 Salad×2",
      "2026-12-16 1 After the range×2",
    ]);

    const res = await apply(client, template.id, "2026-12-14", "replace");
    expect(await res.json()).toEqual({ from: "2026-12-14", to: "2026-12-15", added: 2 });
    expect(await planned(client, "2026-12-14", "2026-12-16")).toEqual([
      "2026-12-14 0 Porridge×2",
      "2026-12-15 0 Empty day after×2",
      "2026-12-16 1 After the range×2",
    ]);
  });

  it("renames and deletes a template", async () => {
    const client = await newHousehold();
    const { breakfast } = await slots(client);
    await plan(client, breakfast, "2026-12-07", "Porridge");
    const template = await save(client, "Week A", "2026-12-07", "2026-12-07");

    const renamed = await client["plan-templates"][":id"].$patch({
      param: { id: template.id },
      json: { name: "Light week" },
    });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ ...template, name: "Light week" });

    const deleted = await client["plan-templates"][":id"].$delete({ param: { id: template.id } });
    expect(deleted.status).toBe(204);
    expect(await (await client["plan-templates"].$get()).json()).toEqual({ planTemplates: [] });
    expect(
      (await client["plan-templates"][":id"].$delete({ param: { id: template.id } })).status,
    ).toBe(204);
    expect((await apply(client, template.id, "2026-12-14", "add")).status).toBe(404);
  });

  it("follows Meal Slot removals: moved meals move, deleted ones go", async () => {
    const client = await newHousehold();
    const { breakfast, lunch, snack } = await slots(client);
    await plan(client, breakfast, "2026-12-07", "Porridge");
    await plan(client, snack, "2026-12-07", "Apple");
    await plan(client, lunch, "2026-12-07", "Salad");
    const template = await save(client, "Day", "2026-12-07", "2026-12-07");

    const moved = await client["meal-slots"][":id"].$delete({
      param: { id: snack },
      query: { plannedMeals: "move", to: breakfast },
    });
    expect(moved.status).toBe(204);
    const deleted = await client["meal-slots"][":id"].$delete({
      param: { id: lunch },
      query: { plannedMeals: "delete" },
    });
    expect(deleted.status).toBe(204);

    await apply(client, template.id, "2026-12-14", "add");
    expect(await planned(client, "2026-12-14", "2026-12-14")).toEqual([
      "2026-12-14 0 Porridge×2",
      "2026-12-14 0 Apple×2",
    ]);
    const [listed] = (await (await client["plan-templates"].$get()).json()).planTemplates;
    expect(listed?.meals).toBe(2);
  });

  it("scopes templates to the Household and requires a session", async () => {
    const owner = await newHousehold();
    const other = await newHousehold();
    const { breakfast } = await slots(owner);
    await plan(owner, breakfast, "2026-12-07", "Porridge");
    const template = await save(owner, "Mine", "2026-12-07", "2026-12-07");

    expect(await (await other["plan-templates"].$get()).json()).toEqual({ planTemplates: [] });
    expect((await apply(other, template.id, "2026-12-14", "add")).status).toBe(404);
    expect(
      (
        await other["plan-templates"][":id"].$patch({
          param: { id: template.id },
          json: { name: "Taken" },
        })
      ).status,
    ).toBe(404);
    await other["plan-templates"][":id"].$delete({ param: { id: template.id } });
    expect((await owner["plan-templates"].$get()).status).toBe(200);
    expect((await (await owner["plan-templates"].$get()).json()).planTemplates).toHaveLength(1);
    expect((await api.client["plan-templates"].$get()).status).toBe(401);
  });
});
