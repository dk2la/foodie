import { describe, expect, it } from "vitest";
import {
  buildShoppingList,
  groupShoppingList,
  type ShoppingIngredient,
  type ShoppingListItem,
  type ShoppingMeal,
} from "./shopping-list.js";
import type { StoreSection } from "./store-sections.js";
import type { Quantity, Unit } from "./units.js";

const onion = { id: "onion", pieceWeightG: 150 };
const egg = { id: "egg", pieceWeightG: 50 };
const milk = { id: "milk", densityGPerMl: 1.03 };
const flour = { id: "flour" };
const salt = { id: "salt" };

const range = { from: "2026-12-01", to: "2026-12-07" };

function q(amount: number, unit: Unit): Quantity {
  return { amount, unit };
}

/** One Planned Meal on the range's first day, cooked for the Recipe's own Servings. */
function oneMeal(ingredients: ShoppingIngredient[]): ShoppingMeal[] {
  return [{ date: range.from, servings: 2, recipe: { servings: 2, ingredients } }];
}

describe("buildShoppingList sums one Product's Ingredients", () => {
  it.each([
    {
      name: '"1 onion" + "200 g onion" → ~350 g, ≈2.3 pcs',
      ingredients: [
        { product: onion, quantity: q(1, "pcs") },
        { product: onion, quantity: q(200, "g") },
      ],
      items: [
        {
          kind: "product",
          product: onion,
          quantity: q(350, "g"),
          approximate: true,
          pieces: expect.closeTo(2.333, 3),
        },
      ],
    },
    {
      name: "grams of a Product with a per-piece weight also show pieces",
      ingredients: [{ product: onion, quantity: q(300, "g") }],
      items: [
        { kind: "product", product: onion, quantity: q(300, "g"), approximate: false, pieces: 2 },
      ],
    },
    {
      name: "pieces with pieces stay in pieces",
      ingredients: [
        { product: egg, quantity: q(1, "pcs") },
        { product: egg, quantity: q(2, "pcs") },
      ],
      items: [{ kind: "product", product: egg, quantity: q(3, "pcs"), approximate: false }],
    },
    {
      name: "volumes add up in ml",
      ingredients: [
        { product: milk, quantity: q(500, "ml") },
        { product: milk, quantity: q(1, "l") },
        { product: milk, quantity: q(1, "tbsp") },
      ],
      items: [{ kind: "product", product: milk, quantity: q(1515, "ml"), approximate: false }],
    },
    {
      name: "kg and g add up in g",
      ingredients: [
        { product: flour, quantity: q(1, "kg") },
        { product: flour, quantity: q(500, "g") },
      ],
      items: [{ kind: "product", product: flour, quantity: q(1500, "g"), approximate: false }],
    },
    {
      name: "volume and mass join in grams through density",
      ingredients: [
        { product: milk, quantity: q(100, "ml") },
        { product: milk, quantity: q(100, "g") },
      ],
      items: [{ kind: "product", product: milk, quantity: q(203, "g"), approximate: true }],
    },
    {
      name: "without density, volume and mass stay separate Shopping Items",
      ingredients: [
        { product: flour, quantity: q(1, "tbsp") },
        { product: flour, quantity: q(200, "g") },
      ],
      items: [
        { kind: "product", product: flour, quantity: q(15, "ml"), approximate: false },
        { kind: "product", product: flour, quantity: q(200, "g"), approximate: false },
      ],
    },
    {
      name: "pieces and volume without density stay separate, not half-turned into grams",
      ingredients: [
        { product: egg, quantity: q(2, "pcs") },
        { product: egg, quantity: q(100, "ml") },
      ],
      items: [
        { kind: "product", product: egg, quantity: q(2, "pcs"), approximate: false },
        { kind: "product", product: egg, quantity: q(100, "ml"), approximate: false },
      ],
    },
    {
      name: "pieces join grams while volume without density stays separate",
      ingredients: [
        { product: egg, quantity: q(1, "pcs") },
        { product: egg, quantity: q(10, "g") },
        { product: egg, quantity: q(5, "ml") },
      ],
      items: [
        {
          kind: "product",
          product: egg,
          quantity: q(60, "g"),
          approximate: true,
          pieces: expect.closeTo(1.2, 5),
        },
        { kind: "product", product: egg, quantity: q(5, "ml"), approximate: false },
      ],
    },
    {
      name: 'a Product only "to taste" is listed without a quantity',
      ingredients: [
        { product: salt, quantity: null },
        { product: salt, quantity: null },
      ],
      items: [{ kind: "product", product: salt, quantity: null, approximate: false }],
    },
    {
      name: '"to taste" adds nothing to a measured amount of the same Product',
      ingredients: [
        { product: salt, quantity: null },
        { product: salt, quantity: q(5, "g") },
      ],
      items: [{ kind: "product", product: salt, quantity: q(5, "g"), approximate: false }],
    },
  ] satisfies { name: string; ingredients: ShoppingIngredient[]; items: unknown[] }[])(
    "$name",
    ({ ingredients, items }) => {
      expect(buildShoppingList(oneMeal(ingredients), range)).toEqual(items);
    },
  );
});

describe("buildShoppingList", () => {
  it("sums one Product across Planned Meals, scaled by each Planned Meal's Servings", () => {
    const meals: ShoppingMeal[] = [
      {
        date: "2026-12-01",
        servings: 4,
        recipe: { servings: 2, ingredients: [{ product: flour, quantity: q(100, "g") }] },
      },
      {
        date: "2026-12-02",
        servings: 1,
        recipe: { servings: 3, ingredients: [{ product: flour, quantity: q(150, "g") }] },
      },
    ];
    expect(buildShoppingList(meals, range)).toEqual([
      { kind: "product", product: flour, quantity: q(250, "g"), approximate: false },
    ]);
  });

  it("lists unmatched Ingredients as they were written, scaled, never merged, in order", () => {
    const love = { text: "a pinch of love", product: null, quantity: null };
    const sauce = { text: "my sauce", product: null, quantity: q(100, "ml") };
    const sauceAgain = { text: "my sauce", product: null, quantity: q(50, "ml") };
    const meals = [
      {
        date: range.from,
        servings: 2,
        recipe: {
          servings: 1,
          ingredients: [love, { text: "onion", product: onion, quantity: q(1, "pcs") }, sauce],
        },
      },
      { date: range.to, servings: 1, recipe: { servings: 1, ingredients: [sauceAgain] } },
    ];
    expect(buildShoppingList(meals, range)).toEqual([
      { kind: "unmatched", ingredient: love, quantity: null },
      { kind: "product", product: onion, quantity: q(2, "pcs"), approximate: false },
      { kind: "unmatched", ingredient: sauce, quantity: q(200, "ml") },
      { kind: "unmatched", ingredient: sauceAgain, quantity: q(50, "ml") },
    ]);
  });

  it("takes only Planned Meals inside the date range, both ends included", () => {
    const meal = (date: string, amount: number): ShoppingMeal => ({
      date,
      servings: 1,
      recipe: { servings: 1, ingredients: [{ product: flour, quantity: q(amount, "g") }] },
    });
    const meals = [
      meal("2026-11-30", 1),
      meal("2026-12-01", 10),
      meal("2026-12-07", 100),
      meal("2026-12-08", 1000),
    ];
    expect(buildShoppingList(meals, range)).toEqual([
      { kind: "product", product: flour, quantity: q(110, "g"), approximate: false },
    ]);
  });

  it("returns an empty list when no Planned Meal is in the range", () => {
    expect(buildShoppingList([], range)).toEqual([]);
  });

  it("rejects a Planned Meal with non-positive Servings", () => {
    const meals: ShoppingMeal[] = [
      { date: range.from, servings: 0, recipe: { servings: 2, ingredients: [] } },
    ];
    expect(() => buildShoppingList(meals, range)).toThrow(RangeError);
  });
});

describe("groupShoppingList", () => {
  const item = (
    name: string,
    storeSection: StoreSection,
    pantryStaple = false,
  ): ShoppingListItem => ({
    id: name,
    kind: "product",
    name,
    productId: name,
    quantity: null,
    approximate: false,
    pieces: null,
    storeSection,
    pantryStaple,
    bought: false,
  });

  it("groups items by Store Section in store order, keeping the list order inside a section", () => {
    const milk = item("milk", "dairy");
    const onion = item("onion", "produce");
    const cheese = item("cheese", "dairy");
    const dill = item("dill", "produce");
    const towels = item("towels", "other");

    expect(groupShoppingList([milk, towels, onion, cheese, dill])).toEqual({
      sections: [
        { section: "produce", items: [onion, dill] },
        { section: "dairy", items: [milk, cheese] },
        { section: "other", items: [towels] },
      ],
      pantryStaples: [],
    });
  });

  it("leaves Pantry Staples out of the sections and lists them apart, in store order", () => {
    const salt = item("salt", "spices", true);
    const onion = item("onion", "produce");
    const oil = item("oil", "condiments", true);
    const flour = item("flour", "baking", true);

    expect(groupShoppingList([salt, onion, oil, flour])).toEqual({
      sections: [{ section: "produce", items: [onion] }],
      pantryStaples: [flour, oil, salt],
    });
  });

  it("is empty for an empty list", () => {
    expect(groupShoppingList([])).toEqual({ sections: [], pantryStaples: [] });
  });
});
