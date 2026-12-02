import { recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  emptyIngredient,
  emptyRecipe,
  formatNumber,
  parseNumber,
  parseTags,
  withoutIngredientKey,
} from "./recipe-form";

describe("parseNumber", () => {
  it("reads whole and decimal numbers, with a dot or a comma", () => {
    expect(parseNumber("2")).toBe(2);
    expect(parseNumber(" 0.5 ")).toBe(0.5);
    expect(parseNumber("1,25")).toBe(1.25);
  });

  it("treats a blank field as no value and junk as NaN for the schema to reject", () => {
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("  ")).toBeNull();
    expect(parseNumber("abc")).toBeNaN();
  });
});

describe("formatNumber", () => {
  it("shows no value as an empty field", () => {
    expect(formatNumber(null)).toBe("");
    expect(formatNumber(undefined)).toBe("");
    expect(formatNumber(1.5)).toBe("1.5");
  });
});

describe("parseTags", () => {
  it("splits on commas and drops blanks", () => {
    expect(parseTags("quick, vegan,, ")).toEqual(["quick", "vegan"]);
    expect(parseTags("")).toEqual([]);
  });
});

describe("withoutIngredientKey", () => {
  it("unlinks a removed Ingredient from every Step", () => {
    const steps = [
      { text: "a", ingredientKeys: ["x", "y"] },
      { text: "b", ingredientKeys: ["y"] },
    ];
    expect(withoutIngredientKey(steps, "y")).toEqual([
      { text: "a", ingredientKeys: ["x"] },
      { text: "b", ingredientKeys: [] },
    ]);
  });
});

describe("emptyRecipe", () => {
  it("starts with one Ingredient and one Step that the user must fill in", () => {
    const result = recipeInputSchema.safeParse(emptyRecipe());
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(["title", "ingredientGroups.0.ingredients.0.name", "steps.0.text"]);
  });

  it("gives each new Ingredient its own key", () => {
    expect(emptyIngredient().key).not.toBe(emptyIngredient().key);
  });
});
