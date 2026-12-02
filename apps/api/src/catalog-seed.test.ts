import { readProductSeed } from "@foodie/db";
import { recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { readCatalogReview, readCatalogSeed } from "./catalog-seed.js";
import { translationProblems } from "./catalog-translation.js";
import { productsByFdcId, verifyCatalogRecipe } from "./catalog-verification.js";

const catalog = await readCatalogSeed();
const review = await readCatalogReview();
const products = productsByFdcId(await readProductSeed());

describe.each(catalog.map((s) => [s.recipe.title, s] as const))("Catalog seed: %s", (_, seed) => {
  it("is a valid Recipe", () => {
    expect(recipeInputSchema.safeParse(seed.recipe).error).toBeUndefined();
  });

  it("passes Nutrition verification", () => {
    expect(verifyCatalogRecipe(seed, products).problems).toEqual([]);
  });

  // Missing or outdated translations are allowed (they show in English until
  // `catalog:translate` runs), but a translation that is there must line up with the Recipe
  // and keep its numbers.
  it.each(Object.entries(seed.translations))("has a sound %s translation", (_, t) => {
    expect(translationProblems(seed, t)).toEqual([]);
  });
});

describe("Catalog seed", () => {
  it("has unique ids, also against Recipes waiting for review", () => {
    const ids = [...catalog, ...review.map((r) => r.seed)].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has unique titles", () => {
    const titles = catalog.map((s) => s.recipe.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
  });
});
