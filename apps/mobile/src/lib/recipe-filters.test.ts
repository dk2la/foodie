import { NO_RECIPE_FILTERS, type RecipeFilters } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { filterChips, withoutChip } from "./recipe-filters";

const filters: RecipeFilters = {
  tags: ["quick"],
  cuisines: ["Italian"],
  maxMinutes: 30,
  diet: "vegan",
  allergens: ["gluten", "soy"],
};

describe("filterChips", () => {
  it("shows one chip per active filter", () => {
    expect(filterChips(filters)).toEqual([
      { kind: "maxMinutes", value: 30 },
      { kind: "diet", value: "vegan" },
      { kind: "allergen", value: "gluten" },
      { kind: "allergen", value: "soy" },
      { kind: "cuisine", value: "Italian" },
      { kind: "tag", value: "quick" },
    ]);
  });

  it("shows nothing for no filters or the omnivore diet", () => {
    expect(filterChips(NO_RECIPE_FILTERS)).toEqual([]);
    expect(filterChips({ ...NO_RECIPE_FILTERS, diet: "omnivore" })).toEqual([]);
  });
});

describe("withoutChip", () => {
  it("removes exactly the filter the chip stands for", () => {
    expect(withoutChip(filters, { kind: "allergen", value: "gluten" }).allergens).toEqual(["soy"]);
    expect(withoutChip(filters, { kind: "diet", value: "vegan" }).diet).toBeNull();
    expect(withoutChip(filters, { kind: "maxMinutes", value: 30 }).maxMinutes).toBeNull();
    expect(withoutChip(filters, { kind: "tag", value: "quick" }).tags).toEqual([]);
    expect(withoutChip(filters, { kind: "cuisine", value: "Italian" })).toEqual({
      ...filters,
      cuisines: [],
    });
  });

  it("clears everything when every chip is removed", () => {
    const cleared = filterChips(filters).reduce(withoutChip, filters);
    expect(cleared).toEqual(NO_RECIPE_FILTERS);
  });
});
