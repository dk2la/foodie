import { recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { CATALOG_SEED } from "./catalog-seed.js";

describe.each(CATALOG_SEED.map((s) => [s.recipe.title, s] as const))(
  "Catalog seed: %s",
  (_, seed) => {
    it("is a valid Recipe", () => {
      expect(recipeInputSchema.safeParse(seed.recipe).error).toBeUndefined();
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

    it("has a unique id", () => {
      expect(CATALOG_SEED.filter((s) => s.id === seed.id)).toHaveLength(1);
    });
  },
);
