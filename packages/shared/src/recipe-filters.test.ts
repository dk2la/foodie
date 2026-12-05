import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  dietaryConflict,
  dietsWithin,
  healthProfileFilters,
  NO_RECIPE_FILTERS,
  recipeFiltersQuery,
  recipeFiltersQuerySchema,
  withHealthProfile,
} from "./recipe-filters.js";

const parse = (query: Record<string, string | string[]>) =>
  recipeFiltersQuerySchema.safeParse(query);

describe("recipeFiltersQuerySchema", () => {
  it("reads no parameters as no filters and ignores other parameters", () => {
    expect(parse({ offset: "20", q: "soup" }).data).toEqual(NO_RECIPE_FILTERS);
  });

  it("reads a parameter given once or repeated", () => {
    expect(
      parse({
        tag: ["Quick", "breakfast", "quick"],
        cuisine: "Italian",
        maxMinutes: "30",
        diet: "vegan",
        allergen: ["gluten", "milk"],
      }).data,
    ).toEqual({
      tags: ["quick", "breakfast"],
      cuisines: ["Italian"],
      maxMinutes: 30,
      diet: "vegan",
      allergens: ["gluten", "milk"],
    });
  });

  it("rejects unknown diets and allergens and bad times", () => {
    expect(parse({ diet: "keto" }).success).toBe(false);
    expect(parse({ allergen: "celery" }).success).toBe(false);
    expect(parse({ maxMinutes: "0" }).success).toBe(false);
    expect(parse({ maxMinutes: "soon" }).success).toBe(false);
    expect(parse({ tag: "" }).success).toBe(false);
  });

  it("round-trips through recipeFiltersQuery", () => {
    const filters = {
      tags: ["quick"],
      cuisines: ["Turkish", "Italian"],
      maxMinutes: 45,
      diet: "vegetarian" as const,
      allergens: ["eggs" as const],
    };
    expect(parse(recipeFiltersQuery(filters)).data).toEqual(filters);
    expect(recipeFiltersQuery(NO_RECIPE_FILTERS)).toEqual({});
  });
});

describe("activeFilterCount", () => {
  it("counts every tag, cuisine and allergen, and ignores the omnivore diet", () => {
    expect(activeFilterCount(NO_RECIPE_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        tags: ["a", "b"],
        cuisines: ["c"],
        maxMinutes: 30,
        diet: "vegan",
        allergens: ["soy"],
      }),
    ).toBe(6);
    expect(activeFilterCount({ ...NO_RECIPE_FILTERS, diet: "omnivore" })).toBe(0);
  });
});

describe("dietsWithin", () => {
  it("lets a Recipe use Products of its diet or a stricter one", () => {
    expect(dietsWithin("vegan")).toEqual(["vegan"]);
    expect(dietsWithin("vegetarian")).toEqual(["vegetarian", "vegan"]);
    expect(dietsWithin("pescatarian")).toEqual(["pescatarian", "vegetarian", "vegan"]);
    expect(dietsWithin("omnivore")).toHaveLength(4);
  });
});

describe("healthProfileFilters", () => {
  it("filters by the Health Profile's diet type and allergies", () => {
    expect(
      healthProfileFilters({ dietType: "vegetarian", allergies: ["milk", "peanuts"] }),
    ).toEqual({
      ...NO_RECIPE_FILTERS,
      diet: "vegetarian",
      allergens: ["milk", "peanuts"],
    });
  });

  it("filters nothing without a Health Profile, for an omnivore or for one left empty", () => {
    expect(healthProfileFilters(null)).toEqual(NO_RECIPE_FILTERS);
    expect(healthProfileFilters(undefined)).toEqual(NO_RECIPE_FILTERS);
    expect(healthProfileFilters({ dietType: "omnivore", allergies: [] })).toEqual(
      NO_RECIPE_FILTERS,
    );
    expect(healthProfileFilters({ dietType: null, allergies: [] })).toEqual(NO_RECIPE_FILTERS);
  });
});

describe("withHealthProfile", () => {
  const profile = { dietType: "vegetarian" as const, allergies: ["milk" as const] };

  it("adds the Health Profile's diet and allergies to the filters", () => {
    expect(
      withHealthProfile({ ...NO_RECIPE_FILTERS, tags: ["quick"], maxMinutes: 30 }, profile),
    ).toEqual({
      ...NO_RECIPE_FILTERS,
      tags: ["quick"],
      maxMinutes: 30,
      diet: "vegetarian",
      allergens: ["milk"],
    });
  });

  it("keeps the stricter diet and every allergen once", () => {
    expect(
      withHealthProfile(
        { ...NO_RECIPE_FILTERS, diet: "pescatarian", allergens: ["soy", "milk"] },
        profile,
      ),
    ).toEqual({ ...NO_RECIPE_FILTERS, diet: "vegetarian", allergens: ["soy", "milk"] });
    expect(withHealthProfile({ ...NO_RECIPE_FILTERS, diet: "vegan" }, profile)).toEqual({
      ...NO_RECIPE_FILTERS,
      diet: "vegan",
      allergens: ["milk"],
    });
  });

  it("changes nothing without a Health Profile", () => {
    const filters = { ...NO_RECIPE_FILTERS, diet: "vegan" as const, allergens: ["soy" as const] };
    expect(withHealthProfile(filters, null)).toEqual(filters);
  });
});

describe("dietaryConflict", () => {
  const vegetarianNoPeanuts = healthProfileFilters({
    dietType: "vegetarian",
    allergies: ["peanuts"],
  });

  it("passes a Product within the diet and without the allergens", () => {
    expect(dietaryConflict({ diet: "vegan", allergens: [] }, vegetarianNoPeanuts)).toBeNull();
    expect(
      dietaryConflict({ diet: "vegetarian", allergens: ["milk"] }, vegetarianNoPeanuts),
    ).toBeNull();
  });

  it("names the diet or the allergens a Product breaks", () => {
    expect(dietaryConflict({ diet: "omnivore", allergens: [] }, vegetarianNoPeanuts)).toEqual({
      kind: "diet",
      diet: "vegetarian",
    });
    expect(
      dietaryConflict({ diet: "vegan", allergens: ["peanuts", "tree_nuts"] }, vegetarianNoPeanuts),
    ).toEqual({ kind: "allergens", allergens: ["peanuts"] });
  });

  it("fails an Ingredient with no Product or no derived facts (ADR 0040)", () => {
    expect(dietaryConflict(null, vegetarianNoPeanuts)).toEqual({ kind: "unknown" });
    expect(dietaryConflict({ diet: null, allergens: [] }, vegetarianNoPeanuts)).toEqual({
      kind: "unknown",
    });
    const noSoy = healthProfileFilters({ dietType: null, allergies: ["soy"] });
    expect(dietaryConflict({ diet: "vegan", allergens: null }, noSoy)).toEqual({ kind: "unknown" });
  });

  it("checks nothing without restrictions", () => {
    expect(dietaryConflict(null, healthProfileFilters(null))).toBeNull();
    const omnivore = healthProfileFilters({ dietType: "omnivore", allergies: [] });
    expect(dietaryConflict({ diet: null, allergens: null }, omnivore)).toBeNull();
  });
});
