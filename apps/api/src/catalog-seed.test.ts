import { readProductSeed } from "@foodie/db";
import { recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { readCatalogReview, readCatalogSeed } from "./catalog-seed.js";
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

  it("translates only parts the Recipe has", () => {
    const keys = seed.recipe.ingredientGroups.flatMap((g) => g.ingredients.map((i) => i.key));
    for (const [language, t] of Object.entries(seed.translations)) {
      expect(Object.keys(t.ingredients ?? {}), language).toEqual(keys);
      expect(t.steps?.length ?? 0, language).toBe(seed.recipe.steps.length);
      expect(t.groupNames?.length ?? 0, language).toBeLessThanOrEqual(
        seed.recipe.ingredientGroups.length,
      );
    }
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
