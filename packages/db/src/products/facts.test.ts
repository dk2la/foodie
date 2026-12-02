import { describe, expect, it } from "vitest";
import { productFacts } from "./facts.js";
import type { UsdaFood, UsdaPortion } from "./usda.js";

const sr = (modifier: string, gramWeight: number, amount = 1): UsdaPortion => ({
  amount,
  modifier,
  measureUnit: { name: "undetermined" },
  gramWeight,
});
const foundation = (unit: string, gramWeight: number, modifier = "", amount = 1): UsdaPortion => ({
  amount,
  modifier,
  measureUnit: { name: unit },
  gramWeight,
});

function food(description: string, category: string, foodPortions: UsdaPortion[] = []): UsdaFood {
  return {
    fdcId: 1,
    description,
    dataType: "SR Legacy",
    foodCategory: { description: category },
    foodNutrients: [],
    foodPortions,
  };
}

const VEG = "Vegetables and Vegetable Products";

describe("productFacts: per-piece weight", () => {
  it("takes the medium piece when USDA lists several sizes", () => {
    const onion = food("Onions, raw", VEG, [
      sr("cup, chopped", 160),
      sr('slice, medium (1/8" thick)', 14),
      sr('medium (2-1/2" dia)', 110),
      sr("large", 150),
      sr("small", 70),
    ]);
    expect(productFacts(onion).pieceWeightG).toBe(110);
  });

  it("takes an unsized piece (a clove, a fruit) and divides by the portion amount", () => {
    const garlic = food("Garlic, raw", VEG, [sr("tsp", 2.8), sr("cloves", 9, 3)]);
    expect(productFacts(garlic).pieceWeightG).toBe(3);
    const lemon = food("Lemons, raw, without peel", "Fruits and Fruit Juices", [
      sr("cup, sections", 212),
      sr('fruit (2-3/8" dia)', 84),
      sr("NLEA serving", 58),
    ]);
    expect(productFacts(lemon).pieceWeightG).toBe(84);
  });

  it("prefers large over small, and a slice only when nothing else counts", () => {
    const banana = food("Bananas, raw", "Fruits and Fruit Juices", [
      sr("small", 101),
      sr("large", 136),
    ]);
    expect(productFacts(banana).pieceWeightG).toBe(136);
    const bread = food("Bread, white", "Baked Products", [sr("oz", 28.35), sr("slice", 25)]);
    expect(productFacts(bread).pieceWeightG).toBe(25);
  });

  it("reads Foundation portions, whose unit names the piece", () => {
    const onion = food("Onions, yellow, raw", VEG, [
      foundation("Onion", 143, "Edible"),
      foundation("RACC", 85),
    ]);
    expect(productFacts(onion).pieceWeightG).toBe(143);
  });

  it("counts a whole egg without its shell as a piece", () => {
    const egg = food("Eggs, Grade A, Large, egg whole", "Dairy and Egg Products", [
      foundation("egg", 50.3, "whole without shell"),
      foundation("RACC", 50),
    ]);
    expect(productFacts(egg).pieceWeightG).toBe(50.3);
  });

  it("falls back to the measures of a USDA food with the same name", () => {
    const foundationGarlic = food("Garlic, raw", VEG, [foundation("RACC", 85)]);
    const srGarlic = food("Garlic, raw", VEG, [sr("clove", 3), sr("cup", 136)]);
    expect(productFacts(foundationGarlic, [srGarlic])).toMatchObject({
      pieceWeightG: 3,
      densityGPerMl: 0.575,
    });
  });

  it("has no per-piece weight for Products measured by weight or volume", () => {
    const oil = food("Oil, olive, salad or cooking", "Fats and Oils", [
      sr("tablespoon", 13.5),
      sr("cup", 216),
    ]);
    const butter = food("Butter, salted", "Dairy and Egg Products", [
      sr('pat (1" sq, 1/3" high)', 5),
      sr("stick", 113),
      sr("tbsp", 14.2),
    ]);
    const kale = food("Kale, raw", VEG, [foundation("RACC", 85), foundation("oz", 28.4)]);
    expect(productFacts(oil).pieceWeightG).toBeNull();
    expect(productFacts(butter).pieceWeightG).toBeNull();
    expect(productFacts(kale).pieceWeightG).toBeNull();
  });
});

describe("productFacts: density", () => {
  it("derives grams per millilitre from the largest plain volume measure", () => {
    const milk = food("Milk, whole", "Dairy and Egg Products", [
      sr("tbsp", 15),
      sr("cup", 244),
      sr("cup, chopped", 100),
    ]);
    expect(productFacts(milk).densityGPerMl).toBe(1.031);
    const oil = food("Oil, olive, extra virgin", "Fats and Oils", [
      foundation("milliliter", 90.7, "", 100),
    ]);
    expect(productFacts(oil).densityGPerMl).toBe(0.907);
  });

  it("has no density without a plain volume measure", () => {
    const onion = food("Onions, raw", VEG, [sr("cup, chopped", 160), sr("medium", 110)]);
    expect(productFacts(onion).densityGPerMl).toBeNull();
  });
});

describe("productFacts: Store Section", () => {
  it.each([
    ["Onions, raw", VEG, "produce"],
    ["Bananas, raw", "Fruits and Fruit Juices", "produce"],
    ["Raisins, seedless", "Fruits and Fruit Juices", "nuts"],
    ["Orange juice, raw", "Fruits and Fruit Juices", "drinks"],
    ["Lemon juice, raw", "Fruits and Fruit Juices", "produce"],
    ["Beans, snap, green, canned, regular pack", VEG, "canned"],
    ["Peas, green, frozen, unprepared", VEG, "frozen"],
    ["Bread, white", "Baked Products", "bakery"],
    ["Leavening agents, baking soda", "Baked Products", "baking"],
    ["Chicken, broilers or fryers, breast, meat only, raw", "Poultry Products", "meat"],
    ["Beef, ground, 85% lean meat / 15% fat, raw", "Beef Products", "meat"],
    ["Bacon, pre-sliced", "Sausages and Luncheon Meats", "meat"],
    ["Fish, salmon, Atlantic, wild, raw", "Finfish and Shellfish Products", "fish"],
    ["Milk, whole", "Dairy and Egg Products", "dairy"],
    ["Egg, whole, raw, fresh", "Dairy and Egg Products", "dairy"],
    ["Ice creams, vanilla", "Sweets", "frozen"],
    ["Margarine, regular", "Fats and Oils", "dairy"],
    ["Oil, olive, salad or cooking", "Fats and Oils", "condiments"],
    ["Rice, white, long-grain, regular, raw", "Cereal Grains and Pasta", "grains"],
    ["Wheat flour, white, all-purpose, enriched", "Cereal Grains and Pasta", "baking"],
    ["Sugars, granulated", "Sweets", "baking"],
    ["Candies, milk chocolate", "Sweets", "sweets"],
    ["Snacks, potato chips, plain, salted", "Snacks", "sweets"],
    ["Nuts, almonds", "Nut and Seed Products", "nuts"],
    ["Lentils, raw", "Legumes and Legume Products", "grains"],
    ["Soy sauce made from soy and wheat (shoyu)", "Legumes and Legume Products", "condiments"],
    ["Tofu, raw, firm", "Legumes and Legume Products", "produce"],
    ["Salt, table", "Spices and Herbs", "spices"],
    ["Spices, pepper, black", "Spices and Herbs", "spices"],
    ["Vinegar, cider", "Spices and Herbs", "condiments"],
    ["Basil, fresh", "Spices and Herbs", "produce"],
    ["Soup, chicken noodle, canned", "Soups, Sauces, and Gravies", "canned"],
    ["Sauce, pasta, spaghetti/marinara", "Soups, Sauces, and Gravies", "condiments"],
    ["Beverages, coffee, brewed", "Beverages", "drinks"],
    ["Something", "Unknown category", "other"],
  ])("puts %s (%s) into %s", (name, category, section) => {
    expect(productFacts(food(name, category)).storeSection).toBe(section);
  });
});

describe("productFacts: Pantry Staple", () => {
  it.each([
    ["Salt, table", "Spices and Herbs"],
    ["Spices, pepper, black", "Spices and Herbs"],
    ["Spices, oregano, dried", "Spices and Herbs"],
    ["Vinegar, cider", "Spices and Herbs"],
    ["Oil, olive, salad or cooking", "Fats and Oils"],
    ["Sugars, granulated", "Sweets"],
    ["Wheat flour, white, all-purpose, enriched, bleached", "Cereal Grains and Pasta"],
    ["Leavening agents, baking powder, double-acting", "Baked Products"],
    ["Cornstarch", "Cereal Grains and Pasta"],
    ["Soy sauce made from soy and wheat (shoyu)", "Legumes and Legume Products"],
  ])("marks %s as a Pantry Staple", (name, category) => {
    expect(productFacts(food(name, category)).pantryStaple).toBe(true);
  });

  it.each([
    ["Basil, fresh", "Spices and Herbs"],
    ["Onions, raw", VEG],
    ["Milk, whole", "Dairy and Egg Products"],
    ["Butter, salted", "Dairy and Egg Products"],
    ["Sugar-apples, (sweetsop), raw", "Fruits and Fruit Juices"],
    ["Wheat flour, whole-grain", "Cereal Grains and Pasta"],
  ])("does not mark %s as a Pantry Staple", (name, category) => {
    expect(productFacts(food(name, category)).pantryStaple).toBe(false);
  });
});
