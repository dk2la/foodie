import {
  importProductNames,
  importProducts,
  readProductNames,
  readProductSeed,
  schema,
} from "@foodie/db";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addCatalogRecipes } from "./catalog.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

/** The same four hand-written Catalog Recipes catalog.test.ts adds to the shared test database. */
const CATALOG_SEED = (await readCatalogSeed()).slice(0, 4);

describe.skipIf(!testDatabaseUrl)("Meal Plan (real Postgres)", () => {
  async function newHousehold() {
    const token = await api.signInAsGuest();
    const client = api.clientFor(token);
    return { token, client };
  }

  type Client = Awaited<ReturnType<typeof newHousehold>>["client"];

  async function createRecipe(client: Client, title = "Porridge", servings = 2) {
    const res = await client.recipes.$post({
      json: {
        title,
        servings,
        ingredientGroups: [
          { name: null, ingredients: [{ key: "oats", name: "Oats", quantity: null }] },
        ],
        steps: [{ text: "Cook the oats." }],
      },
    });
    if (res.status !== 201) throw new Error(`Creating a recipe failed: ${res.status}`);
    return (await res.json()).id;
  }

  async function mealPlan(client: Client, from: string, to: string) {
    const res = await client["meal-plan"].$get({ query: { from, to } });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("unreachable");
    return res.json();
  }

  /** The Household's Meal Slots; throws unless it has at least one. */
  async function slots(client: Client) {
    const { mealSlots } = await mealPlan(client, "2026-12-01", "2026-12-01");
    const [first, ...rest] = mealSlots;
    if (!first) throw new Error("The Household has no Meal Slots");
    return [first, ...rest] as const;
  }

  function addPlannedMeal(
    client: Client,
    meal: { date: string; mealSlotId: string; recipeId: string; servings?: number; id?: string },
  ) {
    return client["meal-plan"]["planned-meals"].$post({
      json: { id: meal.id ?? crypto.randomUUID(), ...meal },
    });
  }

  it("gives a new Household the four default Meal Slots in order", async () => {
    const { client } = await newHousehold();

    const { mealSlots, plannedMeals } = await mealPlan(client, "2026-11-30", "2026-12-06");

    expect(mealSlots.map((s) => [s.defaultName, s.name, s.position])).toEqual([
      ["breakfast", null, 0],
      ["lunch", null, 1],
      ["dinner", null, 2],
      ["snack", null, 3],
    ]);
    expect(plannedMeals).toEqual([]);
  });

  it("adds a Planned Meal with the Recipe's Servings and lists it in its date range", async () => {
    const { client } = await newHousehold();
    const recipeId = await createRecipe(client, "Porridge", 3);
    const mealSlots = await slots(client);
    const breakfast = mealSlots[0];
    const id = crypto.randomUUID();

    const res = await addPlannedMeal(client, {
      id,
      date: "2026-12-02",
      mealSlotId: breakfast.id,
      recipeId,
    });

    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toEqual({
      id,
      date: "2026-12-02",
      mealSlotId: breakfast.id,
      position: 0,
      servings: 3,
      recipe: {
        id: recipeId,
        title: "Porridge",
        servings: 3,
        totalMinutes: null,
        isCatalog: false,
        ingredients: [{ name: "Oats", quantity: null, product: null }],
      },
    });
    expect((await mealPlan(client, "2026-11-30", "2026-12-06")).plannedMeals).toEqual([created]);
    expect((await mealPlan(client, "2026-12-03", "2026-12-09")).plannedMeals).toEqual([]);
  });

  it("keeps several Planned Meals in a Meal Slot in the order they were added", async () => {
    const { client } = await newHousehold();
    const porridge = await createRecipe(client, "Porridge");
    const eggs = await createRecipe(client, "Eggs");
    const mealSlots = await slots(client);
    const mealSlotId = mealSlots[0].id;

    await addPlannedMeal(client, { date: "2026-12-02", mealSlotId, recipeId: porridge });
    const second = await addPlannedMeal(client, {
      date: "2026-12-02",
      mealSlotId,
      recipeId: eggs,
      servings: 6,
    });

    expect(await second.json()).toMatchObject({ position: 1, servings: 6 });
    const { plannedMeals } = await mealPlan(client, "2026-12-02", "2026-12-02");
    expect(plannedMeals.map((m) => m.recipe.title)).toEqual(["Porridge", "Eggs"]);
  });

  it("saves an add sent twice (offline replay) once", async () => {
    const { client } = await newHousehold();
    const recipeId = await createRecipe(client);
    const mealSlots = await slots(client);
    const meal = {
      id: crypto.randomUUID(),
      date: "2026-12-02",
      mealSlotId: mealSlots[0].id,
      recipeId,
    };

    const first = await addPlannedMeal(client, meal);
    const again = await addPlannedMeal(client, meal);

    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    expect((await mealPlan(client, "2026-12-02", "2026-12-02")).plannedMeals).toHaveLength(1);
  });

  it("scopes the Meal Plan to the Household", async () => {
    const mine = await newHousehold();
    const theirs = await newHousehold();
    const myRecipe = await createRecipe(mine.client);
    const theirRecipe = await createRecipe(theirs.client);
    const mySlot = (await slots(mine.client))[0];
    const theirSlot = (await slots(theirs.client))[0];
    const theirMeal = {
      id: crypto.randomUUID(),
      date: "2026-12-02",
      mealSlotId: theirSlot.id,
      recipeId: theirRecipe,
    };
    expect((await addPlannedMeal(theirs.client, theirMeal)).status).toBe(201);

    // Their Planned Meals and Meal Slots are not listed.
    const plan = await mealPlan(mine.client, "2026-12-02", "2026-12-02");
    expect(plan.plannedMeals).toEqual([]);
    expect(plan.mealSlots.map((s) => s.id)).not.toContain(theirSlot.id);

    // Their Meal Slot, their Recipe and their Planned Meal's id can't be used.
    const date = "2026-12-02";
    const intoTheirSlot = await addPlannedMeal(mine.client, {
      date,
      mealSlotId: theirSlot.id,
      recipeId: myRecipe,
    });
    expect(intoTheirSlot.status).toBe(400);
    const theirRecipeInMySlot = await addPlannedMeal(mine.client, {
      date,
      mealSlotId: mySlot.id,
      recipeId: theirRecipe,
    });
    expect(theirRecipeInMySlot.status).toBe(400);
    const takeTheirId = await addPlannedMeal(mine.client, {
      id: theirMeal.id,
      date,
      mealSlotId: mySlot.id,
      recipeId: myRecipe,
    });
    expect(takeTheirId.status).toBe(409);

    const [stored] = await api.db
      .select()
      .from(schema.plannedMeals)
      .where(eq(schema.plannedMeals.id, theirMeal.id));
    expect(stored?.mealSlotId).toBe(theirSlot.id);
  });

  it("rejects bad input and requires a session", async () => {
    const { client } = await newHousehold();
    const recipeId = await createRecipe(client);
    const mealSlots = await slots(client);

    const badDate = await addPlannedMeal(client, {
      date: "2026-02-30",
      mealSlotId: mealSlots[0].id,
      recipeId,
    });
    expect(badDate.status).toBe(400);
    const tooLong = await client["meal-plan"].$get({
      query: { from: "2026-01-01", to: "2026-12-31" },
    });
    expect(tooLong.status).toBe(400);
    expect(
      (await api.client["meal-plan"].$get({ query: { from: "2026-12-01", to: "2026-12-07" } }))
        .status,
    ).toBe(401);
  });

  it("plans a Catalog Recipe, titled in the UI language", async () => {
    const [shakshuka] = CATALOG_SEED;
    if (!shakshuka) throw new Error("the catalog seed is empty");
    // Products first: the test files share a database, and the first add of the catalog
    // matches its Ingredients to Products for every file.
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
    await addCatalogRecipes(api.db, CATALOG_SEED);
    const { client } = await newHousehold();
    const mealSlots = await slots(client);

    const res = await addPlannedMeal(client, {
      date: "2026-12-02",
      mealSlotId: mealSlots[0].id,
      recipeId: shakshuka.id,
    });

    if (res.status !== 201) throw new Error(`Adding failed: ${res.status}`);
    expect((await res.json()).recipe).toMatchObject({
      id: shakshuka.id,
      title: "Shakshuka",
      servings: shakshuka.recipe.servings,
      isCatalog: true,
    });
    const inRussian = await client["meal-plan"].$get(
      { query: { from: "2026-12-02", to: "2026-12-02" } },
      { headers: { "Accept-Language": "ru" } },
    );
    if (inRussian.status !== 200) throw new Error(`Listing failed: ${inRussian.status}`);
    expect((await inRussian.json()).plannedMeals.map((m) => m.recipe.title)).toEqual(["Шакшука"]);
  }, 120_000);

  it("sends each planned Recipe's Ingredients with Product facts for Daily Nutrition", async () => {
    const [oats] = await api.db
      .insert(schema.products)
      .values({
        // Unique, so Product searches in other tests don't find it.
        name: `Planned oats ${crypto.randomUUID()}`,
        source: "foundation",
        caloriesPer100g: 380,
        proteinPer100g: 13,
        fatPer100g: 7,
        carbsPer100g: 68,
      })
      .returning({ id: schema.products.id });
    if (!oats) throw new Error("inserting a Product failed");
    await api.db
      .insert(schema.productNames)
      .values({ productId: oats.id, language: "ru", name: "Овсянка" });
    const { client } = await newHousehold();
    const created = await client.recipes.$post({
      json: {
        title: "Porridge",
        servings: 2,
        ingredientGroups: [
          {
            name: "Base",
            ingredients: [
              {
                key: "oats",
                name: "Rolled oats",
                productId: oats.id,
                quantity: { amount: 200, unit: "g" },
              },
            ],
          },
          { name: "Top", ingredients: [{ key: "salt", name: "Salt", quantity: null }] },
        ],
        steps: [{ text: "Cook the oats." }],
      },
    });
    if (created.status !== 201) throw new Error(`Creating a recipe failed: ${created.status}`);
    const recipeId = (await created.json()).id;
    const mealSlots = await slots(client);
    await addPlannedMeal(client, { date: "2026-12-02", mealSlotId: mealSlots[0].id, recipeId });

    const res = await client["meal-plan"].$get(
      { query: { from: "2026-12-02", to: "2026-12-02" } },
      { headers: { "Accept-Language": "ru" } },
    );

    if (res.status !== 200) throw new Error(`Listing failed: ${res.status}`);
    expect((await res.json()).plannedMeals[0]?.recipe.ingredients).toEqual([
      {
        name: "Rolled oats",
        quantity: { amount: 200, unit: "g" },
        product: {
          id: oats.id,
          name: "Овсянка",
          caloriesPer100g: 380,
          proteinPer100g: 13,
          fatPer100g: 7,
          carbsPer100g: 68,
          pieceWeightG: null,
          densityGPerMl: null,
        },
      },
      { name: "Salt", quantity: null, product: null },
    ]);
  });

  it("drops a Planned Meal when its Recipe is deleted", async () => {
    const { client } = await newHousehold();
    const recipeId = await createRecipe(client);
    const mealSlots = await slots(client);
    await addPlannedMeal(client, { date: "2026-12-02", mealSlotId: mealSlots[0].id, recipeId });

    await client.recipes[":id"].$delete({ param: { id: recipeId } });

    expect((await mealPlan(client, "2026-12-02", "2026-12-02")).plannedMeals).toEqual([]);
  });
});
