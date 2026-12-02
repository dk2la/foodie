import { readFile } from "node:fs/promises";
import { importProductNames, importProducts, readProductNames, readProductSeed } from "@foodie/db";
import { type ImportDraft, importDraftToRecipeInput } from "@foodie/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";

const api = createTestApi();

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const MAC = "https://kitchen.example/mac/";
const SYRNIKI = "https://site.example/syrniki";
const NEWS = "https://news.example/today";

describe.skipIf(!testDatabaseUrl)("Site Import (real Postgres, saved pages)", () => {
  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
    api.pages.set(MAC, await fixture("json-ld-graph.html"));
    api.pages.set(SYRNIKI, await fixture("microdata.html"));
    api.pages.set(NEWS, await fixture("no-recipe.html"));
  }, 120_000);

  async function importSite(token: string, url: string): Promise<ImportDraft> {
    const res = await api.clientFor(token).imports.site.$post({ json: { url } });
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    return res.json();
  }

  it("turns a link into an Import Draft for a Guest without Pro", async () => {
    const token = await api.signInAsGuest();
    const draft = await importSite(token, MAC);

    expect(draft).toMatchObject({
      source: { url: MAC, author: "Jane Cook" },
      title: "Mac & cheese",
      description: "Creamy, cheesy and quick.",
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 60,
      totalMinutes: 75,
      cuisine: "American",
      steps: [
        { text: "Boil the macaroni." },
        { text: "Drain it." },
        { text: "Stir in the milk and cheese & serve." },
      ],
    });
    const [macaroni, milk, cheddar, unknown] = draft.ingredientGroups[0]?.ingredients ?? [];
    expect(macaroni).toMatchObject({
      line: "200 g macaroni",
      name: "macaroni",
      quantity: { amount: 200, unit: "g" },
    });
    expect(macaroni?.productName).toMatch(/macaroni/i);
    expect(milk).toMatchObject({ name: "milk", quantity: { amount: 480, unit: "ml" } });
    expect(milk?.productName).toMatch(/milk/i);
    expect(cheddar).toMatchObject({ name: "grated cheddar", note: "divided" });
    // An unmatched line stays as an unmatched Ingredient.
    expect(unknown).toMatchObject({
      line: "2 g xqzvwk",
      name: "xqzvwk",
      productId: null,
      productName: null,
      quantity: { amount: 2, unit: "g" },
    });

    // A draft is not a Personal Recipe.
    const recipes = await (await api.clientFor(token).recipes.$get()).json();
    expect(recipes.recipes).toEqual([]);
  });

  it("reads microdata and matches lines in the page's language", async () => {
    const token = await api.signInAsGuest();
    const draft = await importSite(token, SYRNIKI);
    expect(draft).toMatchObject({ title: "Сырники", servings: 2, source: { author: "Мария" } });
    const [cottageCheese, egg, sugar] = draft.ingredientGroups[0]?.ingredients ?? [];
    expect(cottageCheese).toMatchObject({ name: "Творог", quantity: { amount: 400, unit: "g" } });
    expect(egg).toMatchObject({ name: "яйцо", quantity: { amount: 1, unit: "pcs" } });
    expect(egg?.productId).not.toBeNull();
    expect(sugar).toMatchObject({ name: "сахара", quantity: { amount: 2, unit: "tbsp" } });
  });

  it("confirms a draft into a Personal Recipe with its Source and removes the draft", async () => {
    const token = await api.signInAsGuest();
    const client = api.clientFor(token);
    const draft = await importSite(token, MAC);

    const res = await client.imports.drafts[":id"].confirm.$post({
      param: { id: draft.id },
      json: importDraftToRecipeInput(draft),
    });
    expect(res.status).toBe(201);
    if (res.status !== 201) throw new Error("unreachable");
    const recipe = await res.json();
    expect(recipe).toMatchObject({
      title: "Mac & cheese",
      servings: 4,
      source: { url: MAC, author: "Jane Cook" },
    });
    expect(recipe.ingredientGroups[0]?.ingredients).toHaveLength(4);
    expect(recipe.ingredientGroups[0]?.ingredients[3]).toMatchObject({
      name: "xqzvwk",
      productId: null,
    });
    expect(recipe.steps).toHaveLength(3);

    const gone = await client.imports.drafts[":id"].$get({ param: { id: draft.id } });
    expect(gone.status).toBe(404);
  });

  it("keeps the Source link even if the confirmed Recipe names another", async () => {
    const token = await api.signInAsGuest();
    const draft = await importSite(token, MAC);
    const input = importDraftToRecipeInput(draft);
    const res = await api.clientFor(token).imports.drafts[":id"].confirm.$post({
      param: { id: draft.id },
      json: { ...input, source: { url: "https://elsewhere.example/", author: "Me" } },
    });
    if (res.status !== 201) throw new Error(`expected 201, got ${res.status}`);
    expect((await res.json()).source).toEqual({ url: MAC, author: "Me" });
  });

  it("keeps drafts private to their Household and lets them be discarded", async () => {
    const owner = await api.signInAsGuest();
    const stranger = await api.signInAsGuest();
    const draft = await importSite(owner, MAC);

    const peek = await api.clientFor(stranger).imports.drafts[":id"].$get({
      param: { id: draft.id },
    });
    expect(peek.status).toBe(404);
    const steal = await api.clientFor(stranger).imports.drafts[":id"].$delete({
      param: { id: draft.id },
    });
    expect(steal.status).toBe(404);

    const read = await api.clientFor(owner).imports.drafts[":id"].$get({ param: { id: draft.id } });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(draft);

    const discard = await api.clientFor(owner).imports.drafts[":id"].$delete({
      param: { id: draft.id },
    });
    expect(discard.status).toBe(204);
  });

  it("lists the Household's drafts until they are confirmed or discarded", async () => {
    const token = await api.signInAsGuest();
    const client = api.clientFor(token);
    const mac = await importSite(token, MAC);
    const syrniki = await importSite(token, SYRNIKI);
    const stranger = api.clientFor(await api.signInAsGuest());

    const listed = async (c: typeof client) =>
      (await (await c.imports.drafts.$get()).json()).drafts.map((d) => d.id);
    expect(await listed(client)).toEqual([syrniki.id, mac.id]);
    expect((await (await client.imports.drafts.$get()).json()).drafts[0]).toEqual({
      id: syrniki.id,
      title: "Сырники",
      sourceUrl: SYRNIKI,
      createdAt: syrniki.createdAt,
    });
    expect(await listed(stranger)).toEqual([]);

    await client.imports.drafts[":id"].$delete({ param: { id: syrniki.id } });
    await client.imports.drafts[":id"].confirm.$post({
      param: { id: mac.id },
      json: importDraftToRecipeInput(mac),
    });
    expect(await listed(client)).toEqual([]);
  });

  it("says so when a page has no Recipe or cannot be fetched", async () => {
    const client = api.clientFor(await api.signInAsGuest());
    const none = await client.imports.site.$post({ json: { url: NEWS } });
    expect(none.status).toBe(422);
    expect(await none.json()).toEqual({ error: "no recipe found" });

    const down = await client.imports.site.$post({ json: { url: "https://down.example/" } });
    expect(down.status).toBe(422);
    expect(await down.json()).toEqual({ error: "page unavailable", reason: "unreachable" });
  });

  it("records each Site Import's outcome, without the link", async () => {
    const token = await api.signInAsGuest();
    const client = api.clientFor(token);
    const userId = (await (await client.me.$get()).json()).user.id;
    await importSite(token, MAC);
    await client.imports.site.$post({ json: { url: NEWS } });
    await client.imports.site.$post({ json: { url: "https://down.example/" } });
    // Not a link at all: nothing was imported, so nothing to count.
    await client.imports.site.$post({ json: { url: "not a link" } });

    expect(api.events.filter((e) => e.userId === userId)).toEqual([
      {
        userId,
        event: "import_finished",
        properties: { source: "site", succeeded: true, error: null },
      },
      {
        userId,
        event: "import_finished",
        properties: { source: "site", succeeded: false, error: "no_recipe" },
      },
      {
        userId,
        event: "import_finished",
        properties: { source: "site", succeeded: false, error: "page_unavailable" },
      },
    ]);
  });

  it("needs a session", async () => {
    const res = await api.client.imports.site.$post({ json: { url: MAC } });
    expect(res.status).toBe(401);
  });
});
