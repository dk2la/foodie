import { describe, expect, it } from "vitest";
import { dietFacts } from "./diet.js";

const facts = (name: string, category: string) => dietFacts(name, category);

describe("dietFacts: diet", () => {
  it.each([
    ["Onions, raw", "Vegetables and Vegetable Products", "vegan"],
    ["Oil, olive, salad or cooking", "Fats and Oils", "vegan"],
    ["Honey", "Sweets", "vegetarian"],
    ["Milk, whole, 3.25% milkfat, with added vitamin D", "Dairy and Egg Products", "vegetarian"],
    ["Eggs, Grade A, Large, egg whole", "Dairy and Egg Products", "vegetarian"],
    ["Egg, duck, whole, fresh, raw", "Dairy and Egg Products", "vegetarian"],
    ["Fish, salmon, Atlantic, wild, raw", "Finfish and Shellfish Products", "pescatarian"],
    ["Sauce, fish, ready-to-serve", "Soups, Sauces, and Gravies", "pescatarian"],
    ["Beef, ground, 80% lean meat / 20% fat, raw", "Beef Products", "omnivore"],
    ["Soup, chicken broth, low sodium, canned", "Soups, Sauces, and Gravies", "omnivore"],
    ["Lard", "Fats and Oils", "omnivore"],
    ["Gelatins, dry powder, unsweetened", "Sweets", "omnivore"],
    ["Bacon bits, meatless", "Legumes and Legume Products", "vegan"],
    ["Soup, vegetable broth, ready to serve", "Soups, Sauces, and Gravies", "vegan"],
    ["Nuts, coconut meat, raw", "Nut and Seed Products", "vegan"],
  ])("%s is %s", (name, category, diet) => {
    expect(facts(name, category).diet).toBe(diet);
  });

  it("does not take plants named after animals for animals", () => {
    expect(facts("Mushrooms, oyster, raw", "Vegetables and Vegetable Products")).toEqual({
      diet: "vegan",
      allergens: [],
    });
    expect(facts("Squash, summer, scallop, raw", "Vegetables and Vegetable Products").diet).toBe(
      "vegan",
    );
    expect(facts("Spices, poultry seasoning", "Spices and Herbs").diet).toBe("vegan");
  });
});

describe("dietFacts: allergens", () => {
  it("finds milk and lactose in dairy, but not lactose in lactose-free milk", () => {
    expect(facts("Cheese, brie", "Dairy and Egg Products").allergens).toEqual(["lactose", "milk"]);
    expect(
      facts("Milk, lowfat, fluid, 1% milkfat, lactose reduced", "Dairy and Egg Products").allergens,
    ).toEqual(["milk"]);
  });

  it("does not take plant milks and nut butters for milk", () => {
    expect(facts("Soy milk, sweetened, plain", "Legumes and Legume Products").allergens).toEqual([
      "soy",
    ]);
    expect(facts("Almond milk, unsweetened, plain", "Beverages").allergens).toEqual(["tree_nuts"]);
    expect(facts("Peanut butter, chunky", "Legumes and Legume Products").allergens).toEqual([
      "peanuts",
    ]);
    expect(facts("Coconut milk, canned", "Nut and Seed Products").allergens).toEqual([]);
  });

  it("finds gluten in wheat, barley, rye, oats and baked goods, not in rice or corn flour", () => {
    expect(facts("Wheat flour, white, all-purpose", "Cereal Grains and Pasta").allergens).toEqual([
      "gluten",
    ]);
    expect(facts("Oats, whole grain, rolled", "Cereal Grains and Pasta").allergens).toEqual([
      "gluten",
    ]);
    expect(facts("Bread, whole-wheat", "Baked Products").allergens).toEqual(["gluten"]);
    expect(
      facts("Soy sauce made from soy and wheat (shoyu)", "Legumes and Legume Products"),
    ).toMatchObject({ allergens: ["gluten", "soy"] });
    expect(facts("Rice flour, brown", "Cereal Grains and Pasta").allergens).toEqual([]);
    expect(facts("Corn flour, masa harina", "Cereal Grains and Pasta").allergens).toEqual([]);
    expect(facts("Schar, Gluten-Free, Classic White Rolls", "Baked Products").allergens).toEqual(
      [],
    );
    expect(facts("Beverages, carbonated, ginger ale", "Beverages").allergens).toEqual([]);
  });

  it("assumes sweet baked goods contain milk and eggs", () => {
    expect(facts("Muffins, blueberry, commercially prepared", "Baked Products")).toEqual({
      diet: "vegetarian",
      allergens: ["gluten", "lactose", "milk", "eggs"],
    });
  });

  it("finds eggs in mayonnaise and egg noodles", () => {
    expect(facts("Mayonnaise, reduced fat", "Fats and Oils").allergens).toEqual(["eggs"]);
    expect(facts("Noodles, egg, enriched, dry", "Cereal Grains and Pasta").allergens).toEqual([
      "gluten",
      "eggs",
    ]);
    expect(facts("Eggplant, raw", "Vegetables and Vegetable Products").allergens).toEqual([]);
  });

  it("tells peanuts from tree nuts, and flags both when the nuts are not named", () => {
    expect(facts("Peanuts, all types, raw", "Legumes and Legume Products").allergens).toEqual([
      "peanuts",
    ]);
    expect(facts("Nuts, almonds", "Nut and Seed Products").allergens).toEqual(["tree_nuts"]);
    expect(facts("Candies, fudge, vanilla with nuts", "Sweets").allergens).toEqual([
      "lactose",
      "milk",
      "peanuts",
      "tree_nuts",
    ]);
    expect(
      facts("Nuts, mixed nuts, dry roasted, with peanuts", "Nut and Seed Products").allergens,
    ).toEqual(["peanuts", "tree_nuts"]);
    expect(facts("Seeds, sunflower seed kernels", "Nut and Seed Products").allergens).toEqual([]);
  });

  it("tells fish from shellfish", () => {
    expect(facts("Crustaceans, shrimp, raw", "Finfish and Shellfish Products").allergens).toEqual([
      "shellfish",
    ]);
    expect(facts("Fish, cod, Atlantic, raw", "Finfish and Shellfish Products").allergens).toEqual([
      "fish",
    ]);
    expect(facts("Sauce, worcestershire", "Soups, Sauces, and Gravies").allergens).toEqual([
      "fish",
    ]);
  });

  it("finds soy and sesame", () => {
    expect(facts("Tofu, firm", "Legumes and Legume Products").allergens).toEqual(["soy"]);
    expect(facts("Hummus, commercial", "Legumes and Legume Products").allergens).toEqual([
      "sesame",
    ]);
  });
});
