import {
  createDb,
  type Db,
  importProductNames,
  importProducts,
  migrateDb,
  readProductNames,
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
    const names = await readProductNames();
    // The import is repeatable: a second run must not duplicate Products or names.
    for (let run = 0; run < 2; run++) {
      await importProducts(db, seed);
      await importProductNames(db, names);
    }
    app = createApp({ db });
  }, 120_000);

  afterAll(async () => {
    await db?.close();
    await pg?.stop();
  });

  async function search(q: string, lang?: string) {
    const query = `q=${encodeURIComponent(q)}${lang ? `&lang=${lang}` : ""}`;
    const res = await app.request(`/products/search?${query}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { products: { name: string; caloriesPer100g: number }[] };
    return body.products;
  }

  it("finds a Product by its exact name, with nutrition per 100 g", async () => {
    const [first] = await search("Onions, raw");
    expect(first?.name).toBe("Onions, raw");
    expect(first?.caloriesPer100g).toBeCloseTo(40, 0);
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

  describe("in other languages", () => {
    it.each([
      ["ru", "морковь", "Морковь, сырая"],
      ["de", "Zwiebeln", "Zwiebeln, roh"],
      ["es", "cebolla", "Cebollas, crudas"],
      ["zh", "洋葱", "洋葱, 生"],
      ["ja", "玉ねぎ", "玉ねぎ, 生"],
      ["ko", "마늘", "마늘, 생것"],
    ])("finds %s names: %s", async (lang, q, expected) => {
      const [first] = await search(q, lang);
      expect(first?.name).toBe(expected);
    });

    it("matches inflected and partial words with the language's stemming", async () => {
      expect((await search("моркови", "ru"))[0]?.name).toBe("Морковь, сырая");
      expect((await search("брокк", "ru"))[0]?.name).toMatch(/^Брокколи/);
    });

    it("finds Chinese names by a substring", async () => {
      const names = (await search("洋葱", "zh")).map((p) => p.name);
      expect(names).toContain("红洋葱, 生");
    });

    it("returns the same Product with the name in the requested language", async () => {
      const [en] = await search("Onions, raw");
      const [ja] = await search("玉ねぎ, 生", "ja");
      expect(ja?.name).toBe("玉ねぎ, 生");
      expect(ja?.caloriesPer100g).toBe(en?.caloriesPer100g);
    });

    it("finds Products by their English name and names them in the language", async () => {
      expect((await search("Onions, raw", "ru"))[0]?.name).toBe("Лук репчатый, сырой");
    });

    it("falls back to the English name for a Product without a translation", async () => {
      const name = "Waffles, buttermilk, frozen, ready-to-heat";
      expect((await search(name, "ru"))[0]?.name).toBe(name);
    });

    it("rejects an unknown language", async () => {
      const res = await app.request("/products/search?q=onion&lang=xx");
      expect(res.status).toBe(400);
    });
  });

  it("honours the limit", async () => {
    const res = await app.request("/products/search?q=cheese&limit=3");
    const body = (await res.json()) as { products: unknown[] };
    expect(body.products).toHaveLength(3);
  });
});
