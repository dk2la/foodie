import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  dietsWithin,
  NO_RECIPE_FILTERS,
  recipeFiltersQuery,
  recipeFiltersQuerySchema,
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
