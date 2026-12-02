import type { MealPlan, MealSlot, PlannedMeal } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  dayOf,
  plannedIngredients,
  withChangedPlannedMeal,
  withoutPlannedMeal,
  withPlannedMeal,
} from "./meal-plan-cache";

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

describe("withChangedPlannedMeal", () => {
  const start = "2026-11-30"; // Monday
  const plan: MealPlan = {
    mealSlots: [breakfast, lunch],
    plannedMeals: [
      meal("1", "2026-12-02", "s-b", 0),
      meal("2", "2026-12-02", "s-b", 1),
      meal("3", "2026-12-03", "s-l", 0),
    ],
  };

  it("keeps the place of a Planned Meal whose Servings changed", () => {
    const changed = { ...meal("1", "2026-12-02", "s-b"), servings: 6 };
    const next = withChangedPlannedMeal(plan, start, changed) ?? plan;
    expect(dayOf(next, "2026-12-02")[0]?.meals.map((m) => [m.id, m.servings])).toEqual([
      ["1", 6],
      ["2", 2],
    ]);
  });

  it("puts a moved Planned Meal at the end of its new Meal Slot", () => {
    const next = withChangedPlannedMeal(plan, start, meal("1", "2026-12-03", "s-l")) ?? plan;
    expect(dayOf(next, "2026-12-03")[1]?.meals.map((m) => [m.id, m.position])).toEqual([
      ["3", 0],
      ["1", 1],
    ]);
    expect(dayOf(next, "2026-12-02")[0]?.meals.map((m) => m.id)).toEqual(["2"]);
  });

  it("drops a Planned Meal moved to another week and adds one moved in", () => {
    const out = withChangedPlannedMeal(plan, start, meal("1", "2026-12-09", "s-b"));
    expect(out?.plannedMeals.map((m) => m.id)).toEqual(["2", "3"]);

    const nextWeek: MealPlan = { mealSlots: plan.mealSlots, plannedMeals: [] };
    const into = withChangedPlannedMeal(nextWeek, "2026-12-07", meal("1", "2026-12-09", "s-b", 5));
    expect(into?.plannedMeals.map((m) => [m.id, m.date, m.position])).toEqual([
      ["1", "2026-12-09", 0],
    ]);
  });

  it("leaves weeks that don't hold it, and weeks not loaded, alone", () => {
    const other: MealPlan = { mealSlots: plan.mealSlots, plannedMeals: [] };
    expect(withChangedPlannedMeal(other, "2026-12-14", meal("1", "2026-12-09", "s-b"))).toBe(other);
    expect(
      withChangedPlannedMeal(undefined, start, meal("1", "2026-12-02", "s-b")),
    ).toBeUndefined();
  });
});

describe("withoutPlannedMeal", () => {
  const plan: MealPlan = { mealSlots: [breakfast], plannedMeals: [meal("1", "2026-12-02", "s-b")] };

  it("removes the Planned Meal", () => {
    expect(withoutPlannedMeal(plan, "1")?.plannedMeals).toEqual([]);
  });

  it("leaves a week without it alone", () => {
    expect(withoutPlannedMeal(plan, "2")).toBe(plan);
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
