import {
  createDb,
  type Db,
  importProducts,
  migrateDb,
  type ProductSearchResult,
  readProductSeed,
} from "@foodie/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { startTestPostgres, type TestPostgres } from "./test/postgres.js";

const postgres = await startTestPostgres();

describe.skipIf(!postgres)("GET /products/search (real Postgres)", () => {
  let pg: TestPostgres;
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pg = postgres as TestPostgres;
    db = createDb(pg.url, { max: 2 });
    await migrateDb(db);
    const seed = await readProductSeed();
    await importProducts(db, seed);
    // The import is repeatable: a second run must not duplicate Products.
    await importProducts(db, seed);
    app = createApp({ db });
  }, 120_000);

  afterAll(async () => {
    await db?.close();
    await pg?.stop();
  });

  async function search(q: string) {
    const res = await app.request(`/products/search?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { products: ProductSearchResult[] };
    return body.products;
  }

  it("finds a Product by its exact name, with nutrition per 100 g", async () => {
    const [first] = await search("Onions, raw");
    expect(first?.name).toBe("Onions, raw");
    expect(first?.caloriesPer100g).toBeCloseTo(40, 0);
  });

  it("returns per-piece weight, density, Store Section and Pantry Staple default", async () => {
    const [onion] = await search("Onions, raw");
    expect(onion).toMatchObject({
      pieceWeightG: 110,
      densityGPerMl: null,
      storeSection: "produce",
      pantryStaple: false,
    });
    const salt = (await search("salt, table")).find((p) => p.name === "Salt, table");
    expect(salt).toMatchObject({ storeSection: "spices", pantryStaple: true });
    expect(salt?.densityGPerMl).toBeGreaterThan(1);
  });

  it("ranks the generic Product first for a plain word", async () => {
    const names = (await search("onion")).slice(0, 3).map((p) => p.name);
    expect(names[0]).toBe("Onions, raw");
  });

  it("finds Products by a partial word", async () => {
    const products = await search("brocc");
    expect(products[0]?.name).toMatch(/^Broccoli/);
  });

  it.each([
    ["brocoli", /^Broccoli/],
    ["chiken", /^Chicken/],
    ["tomatoe", /^Tomatoes/],
    ["bananna", /^Bananas/],
  ])("tolerates the typo %s", async (q, expected) => {
    const products = await search(q);
    expect(products[0]?.name).toMatch(expected);
  });

  it("keeps one Product per USDA food after repeated imports", async () => {
    const products = await search("Onions, raw");
    expect(products.filter((p) => p.name === "Onions, raw")).toHaveLength(1);
  });

  it("returns nothing for gibberish and rejects an empty query", async () => {
    expect(await search("xqzvwk")).toEqual([]);
    const res = await app.request("/products/search?q=");
    expect(res.status).toBe(400);
  });

  it("honours the limit", async () => {
    const res = await app.request("/products/search?q=cheese&limit=3");
    const body = (await res.json()) as { products: unknown[] };
    expect(body.products).toHaveLength(3);
  });
});
