import type { MealPlan, MealSlot, PlannedMeal } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { dayOf, plannedIngredients, withPlannedMeal } from "./meal-plan-cache";

const breakfast: MealSlot = { id: "s-b", name: null, defaultName: "breakfast", position: 0 };
const lunch: MealSlot = { id: "s-l", name: null, defaultName: "lunch", position: 1 };
const supper: MealSlot = { id: "s-x", name: "Supper", defaultName: null, position: 2 };

function meal(id: string, date: string, mealSlotId: string, position = 0): PlannedMeal {
  return {
    id,
    date,
    mealSlotId,
    position,
    servings: 2,
    recipe: {
      id: `r-${id}`,
      title: `Recipe ${id}`,
      servings: 2,
      totalMinutes: null,
      isCatalog: false,
      ingredients: [],
    },
  };
}

describe("dayOf", () => {
  it("lists every Meal Slot in order with its Planned Meals on that date", () => {
    const plan: MealPlan = {
      mealSlots: [supper, lunch, breakfast],
      plannedMeals: [
        meal("2", "2026-12-02", "s-b", 1),
        meal("other-day", "2026-12-03", "s-b"),
        meal("1", "2026-12-02", "s-b", 0),
        meal("3", "2026-12-02", "s-x"),
      ],
    };

    expect(
      dayOf(plan, "2026-12-02").map(({ slot, meals }) => [slot.id, meals.map((m) => m.id)]),
    ).toEqual([
      ["s-b", ["1", "2"]],
      ["s-l", []],
      ["s-x", ["3"]],
    ]);
  });
});

describe("withPlannedMeal", () => {
  const plan: MealPlan = {
    mealSlots: [breakfast, lunch],
    plannedMeals: [meal("1", "2026-12-02", "s-b", 0)],
  };

  it("adds a Planned Meal at the end of its Meal Slot", () => {
    const next = withPlannedMeal(plan, meal("2", "2026-12-02", "s-b"));
    expect(next?.plannedMeals.map((m) => [m.id, m.position])).toEqual([
      ["1", 0],
      ["2", 1],
    ]);
  });

  it("does not add the same Planned Meal twice", () => {
    expect(withPlannedMeal(plan, meal("1", "2026-12-02", "s-b"))).toBe(plan);
  });

  it("leaves a week that isn't loaded alone", () => {
    expect(withPlannedMeal(undefined, meal("1", "2026-12-02", "s-b"))).toBeUndefined();
  });
});

describe("plannedIngredients", () => {
  it("flattens a cached Recipe's Ingredient Groups to what Daily Nutrition needs", () => {
    const quantity = { amount: 2, unit: "pcs" as const };
    const ingredient = {
      id: "i",
      name: "Egg",
      productId: null,
      product: null,
      quantity,
      note: "x",
    };

    expect(
      plannedIngredients({
        ingredientGroups: [
          { id: "g1", name: null, ingredients: [ingredient] },
          { id: "g2", name: "Top", ingredients: [{ ...ingredient, name: "Salt", quantity: null }] },
        ],
      }),
    ).toEqual([
      { name: "Egg", quantity, product: null },
      { name: "Salt", quantity: null, product: null },
    ]);
  });

  it("is null when the device hasn't loaded the Recipe", () => {
    expect(plannedIngredients(undefined)).toBeNull();
  });
});
