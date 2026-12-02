import { describe, expect, it } from "vitest";
import { curateUsdaFoods, type UsdaFood } from "./usda.js";

const nutrient = (id: number, amount: number) => ({ nutrient: { id }, amount });

const rawOnion: UsdaFood = {
  fdcId: 170000,
  description: "Onions, raw",
  dataType: "SR Legacy",
  foodCategory: { description: "Vegetables and Vegetable Products" },
  foodNutrients: [
    nutrient(1008, 40),
    nutrient(1003, 1.1),
    nutrient(1004, 0.1),
    nutrient(1005, 9.34),
    nutrient(1062, 166),
  ],
};

describe("curateUsdaFoods", () => {
  it("turns a USDA food into a Product seed with values per 100 g", () => {
    expect(curateUsdaFoods([rawOnion])).toEqual([
      {
        fdcId: 170000,
        name: "Onions, raw",
        source: "sr_legacy",
        caloriesPer100g: 40,
        proteinPer100g: 1.1,
        fatPer100g: 0.1,
        carbsPer100g: 9.34,
      },
    ]);
  });

  it("falls back to Atwater energy and alternative fat and carbohydrate figures", () => {
    const food: UsdaFood = {
      fdcId: 2346384,
      description: "Kale, raw",
      dataType: "Foundation",
      foodCategory: { description: "Vegetables and Vegetable Products" },
      foodNutrients: [
        nutrient(2047, 43.3),
        nutrient(2048, 35.1),
        nutrient(1003, 2.92),
        nutrient(1085, 1.49),
        nutrient(1050, 4.42),
      ],
    };
    expect(curateUsdaFoods([food])[0]).toMatchObject({
      source: "foundation",
      caloriesPer100g: 43.3,
      fatPer100g: 1.49,
      carbsPer100g: 4.42,
    });
  });

  it("skips foods with missing macros and categories that are not cooking ingredients", () => {
    const noProtein: UsdaFood = {
      ...rawOnion,
      fdcId: 1,
      foodNutrients: rawOnion.foodNutrients.filter((n) => n.nutrient.id !== 1003),
    };
    const babyFood: UsdaFood = {
      ...rawOnion,
      fdcId: 2,
      foodCategory: { description: "Baby Foods" },
    };
    const fastFood: UsdaFood = {
      ...rawOnion,
      fdcId: 3,
      foodCategory: { description: "Fast Foods" },
    };
    expect(curateUsdaFoods([noProtein, babyFood, fastFood])).toEqual([]);
  });

  it("skips branded foods, whose names carry an upper-case brand", () => {
    const branded: UsdaFood = {
      ...rawOnion,
      fdcId: 4,
      description: "Sauce, barbecue, KRAFT, original",
    };
    const usda: UsdaFood = { ...rawOnion, fdcId: 6, description: "USDA Commodity, beef, ground" };
    expect(curateUsdaFoods([branded, usda]).map((p) => p.fdcId)).toEqual([6]);
  });

  it("keeps one Product per name, preferring Foundation data over SR Legacy", () => {
    const foundationOnion: UsdaFood = {
      ...rawOnion,
      fdcId: 790646,
      dataType: "Foundation",
      description: "onions, raw",
    };
    const result = curateUsdaFoods([rawOnion, foundationOnion]);
    expect(result.map((p) => [p.fdcId, p.source])).toEqual([[790646, "foundation"]]);
  });

  it("rounds values to two decimals and sorts by FDC id", () => {
    const precise: UsdaFood = {
      ...rawOnion,
      fdcId: 5,
      description: "Onions, red, raw",
      foodNutrients: [
        nutrient(1008, 40.004),
        nutrient(1003, 1.105),
        nutrient(1004, 0.1),
        nutrient(1005, 9.336),
      ],
    };
    const result = curateUsdaFoods([rawOnion, precise, rawOnion]);
    expect(result.map((p) => p.fdcId)).toEqual([5, 170000]);
    expect(result[0]).toMatchObject({
      caloriesPer100g: 40,
      proteinPer100g: 1.11,
      carbsPer100g: 9.34,
    });
  });
});
