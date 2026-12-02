import { beforeAll, describe, expect, it } from "vitest";
import { addCatalogRecipes } from "./catalog.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();
const CATALOG_SEED = (await readCatalogSeed()).slice(0, 4);

const SHAKSHUKA = "c47a1000-0000-4000-8000-000000000001";
const OATS = "c47a1000-0000-4000-8000-000000000002";

async function newGuest() {
  return api.clientFor(await api.signInAsGuest());
}
type Client = Awaited<ReturnType<typeof newGuest>>;

function mark(client: Client, recipeId: string, favorite: boolean, changedAt = new Date()) {
  return client.favorites[":recipeId"].$put({
    param: { recipeId },
    json: { favorite, changedAt: changedAt.toISOString() },
  });
}

async function favoriteIds(client: Client): Promise<string[]> {
  const res = await client.favorites.$get();
  expect(res.status).toBe(200);
  return (await res.json()).recipes.map((r) => r.id);
}

describe.skipIf(!testDatabaseUrl)("Favorites (real Postgres)", () => {
  beforeAll(async () => {
    await addCatalogRecipes(api.db, CATALOG_SEED);
  }, 120_000);

  it("adds and removes a Favorite", async () => {
    const client = await newGuest();
    expect(await favoriteIds(client)).toEqual([]);

    const added = await mark(client, SHAKSHUKA, true);
    expect(added.status).toBe(200);
    expect(await added.json()).toEqual({ favorite: true });
    expect(await favoriteIds(client)).toEqual([SHAKSHUKA]);

    const removed = await mark(client, SHAKSHUKA, false);
    expect(await removed.json()).toEqual({ favorite: false });
    expect(await favoriteIds(client)).toEqual([]);
  });

  it("lists Favorites latest first, titled in the UI language", async () => {
    const client = await newGuest();
    await mark(client, SHAKSHUKA, true, new Date(Date.now() - 60_000));
    await mark(client, OATS, true);

    const res = await client.favorites.$get({}, { headers: { "Accept-Language": "ru" } });
    const { recipes } = await res.json();

    expect(recipes.map((r) => r.id)).toEqual([OATS, SHAKSHUKA]);
    expect(recipes[0]?.title).toBe("Ленивая овсянка с бананом");
  });

  it("belongs to the Household: another Household sees none of it", async () => {
    const mine = await newGuest();
    const theirs = await newGuest();

    await mark(mine, OATS, true);

    expect(await favoriteIds(mine)).toEqual([OATS]);
    expect(await favoriteIds(theirs)).toEqual([]);
    // Their removal touches only their own Favorites.
    await mark(theirs, OATS, false);
    expect(await favoriteIds(mine)).toEqual([OATS]);
  });

  it("last write wins: an older toggle replayed later changes nothing", async () => {
    const client = await newGuest();
    const earlier = new Date(Date.now() - 60_000);

    await mark(client, OATS, false);
    const replayed = await mark(client, OATS, true, earlier);

    expect(await replayed.json()).toEqual({ favorite: false });
    expect(await favoriteIds(client)).toEqual([]);
  });

  it("a device clock in the future can't block later toggles", async () => {
    const client = await newGuest();

    await mark(client, OATS, true, new Date(Date.now() + 24 * 60 * 60 * 1000));
    await mark(client, OATS, false);

    expect(await favoriteIds(client)).toEqual([]);
  });

  it("only a Catalog Recipe can be a Favorite, and it stays unchanged", async () => {
    const client = await newGuest();
    const created = await client.recipes.$post({
      json: {
        title: "My soup",
        servings: 2,
        ingredientGroups: [{ ingredients: [{ key: "water", name: "Water" }] }],
        steps: [{ text: "Boil." }],
      },
    });
    if (created.status !== 201) throw new Error(`HTTP ${created.status}`);
    const personal = await created.json();

    expect((await mark(client, personal.id, true)).status).toBe(404);
    expect((await mark(client, "c47a1000-0000-4000-8000-00000000ffff", true)).status).toBe(404);
    expect((await mark(client, "not-a-uuid", true)).status).toBe(404);

    const before = await (await client.catalog[":id"].$get({ param: { id: OATS } })).json();
    await mark(client, OATS, true);
    const after = await (await client.catalog[":id"].$get({ param: { id: OATS } })).json();
    expect(after).toEqual(before);
  });

  it("rejects a toggle without a valid changedAt", async () => {
    const client = await newGuest();
    const res = await client.favorites[":recipeId"].$put({
      param: { recipeId: OATS },
      json: { favorite: true, changedAt: "yesterday" },
    });
    expect(res.status).toBe(400);
  });
});
