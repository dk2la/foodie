import { describe, expect, it } from "vitest";
import {
  addDays,
  isIsoDate,
  MEAL_PLAN_MAX_DAYS,
  mealPlanRangeSchema,
  type PlannedMeal,
  plannedDayNutrition,
  plannedMealChangeSchema,
  plannedMealInputSchema,
  toIsoDate,
  weekDates,
  weekStart,
} from "./meal-plan.js";

describe("isIsoDate", () => {
  it("accepts real calendar dates only", () => {
    expect(isIsoDate("2026-12-02")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-1-01")).toBe(false);
    expect(isIsoDate("2026-12-02T00:00:00Z")).toBe(false);
  });
});

describe("addDays", () => {
  it("moves across months, years and DST changes", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDays("2026-12-02", 7)).toBe("2026-12-09");
  });
});

describe("weekStart", () => {
  it("is the Monday of the date's week", () => {
    expect(weekStart("2026-12-02")).toBe("2026-11-30"); // Wednesday
    expect(weekStart("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // Sunday
  });
});

describe("weekDates", () => {
  it("lists the seven days from the start", () => {
    expect(weekDates("2026-11-30")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });
});

describe("toIsoDate", () => {
  it("takes the local calendar date, not the UTC one", () => {
    expect(toIsoDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
    expect(toIsoDate(new Date(2026, 0, 5, 0, 15))).toBe("2026-01-05");
  });
});

describe("plannedMealInputSchema", () => {
  const valid = {
    id: "0b9c5a8e-1f4a-4c55-9a43-6f2c6c1b1a01",
    date: "2026-12-02",
    mealSlotId: "0b9c5a8e-1f4a-4c55-9a43-6f2c6c1b1a02",
    recipeId: "0b9c5a8e-1f4a-4c55-9a43-6f2c6c1b1a03",
  };

  it("leaves Servings unset so the Recipe's Servings apply", () => {
    expect(plannedMealInputSchema.parse(valid)).toEqual({ ...valid, servings: null });
  });

  it("rejects a bad date and non-positive Servings", () => {
    expect(plannedMealInputSchema.safeParse({ ...valid, date: "2026-02-30" }).success).toBe(false);
    expect(plannedMealInputSchema.safeParse({ ...valid, servings: 0 }).success).toBe(false);
    expect(plannedMealInputSchema.safeParse({ ...valid, servings: 2.5 }).success).toBe(false);
    expect(plannedMealInputSchema.safeParse({ ...valid, servings: 6 }).success).toBe(true);
  });
});

describe("mealPlanRangeSchema", () => {
  it("accepts an inclusive range up to the maximum length", () => {
    expect(mealPlanRangeSchema.safeParse({ from: "2026-11-30", to: "2026-12-06" }).success).toBe(
      true,
    );
    expect(
      mealPlanRangeSchema.safeParse({
        from: "2026-11-30",
        to: addDays("2026-11-30", MEAL_PLAN_MAX_DAYS - 1),
      }).success,
    ).toBe(true);
  });

  it("rejects reversed or too long ranges", () => {
    expect(mealPlanRangeSchema.safeParse({ from: "2026-12-06", to: "2026-11-30" }).success).toBe(
      false,
    );
    expect(
      mealPlanRangeSchema.safeParse({
        from: "2026-11-30",
        to: addDays("2026-11-30", MEAL_PLAN_MAX_DAYS),
      }).success,
    ).toBe(false);
  });
});

describe("plannedMealChangeSchema", () => {
  const changedAt = "2026-12-02T10:00:00.000Z";

  it("accepts new Servings, a date, a Meal Slot or several at once", () => {
    for (const change of [
      { servings: 6, changedAt },
      { date: "2026-12-03", changedAt },
      { mealSlotId: crypto.randomUUID(), changedAt },
      { servings: 1, date: "2026-12-03", mealSlotId: crypto.randomUUID(), changedAt },
      { servings: 2, changedAt: "2026-12-02T13:00:00+03:00" },
    ]) {
      expect(plannedMealChangeSchema.safeParse(change).success, JSON.stringify(change)).toBe(true);
    }
  });

  it("rejects an empty change, bad values and a missing changedAt", () => {
    for (const change of [
      { changedAt },
      { servings: 0, changedAt },
      { servings: 1.5, changedAt },
      { date: "2026-02-30", changedAt },
      { mealSlotId: "breakfast", changedAt },
      { servings: 2 },
      { servings: 2, changedAt: "yesterday" },
    ]) {
      expect(plannedMealChangeSchema.safeParse(change).success, JSON.stringify(change)).toBe(false);
    }
  });
});

describe("plannedDayNutrition", () => {
  const oats = {
    id: "p-oats",
    name: "Oats",
    caloriesPer100g: 380,
    proteinPer100g: 13,
    fatPer100g: 7,
    carbsPer100g: 68,
    pieceWeightG: null,
    densityGPerMl: null,
  };
  const porridge = {
    id: "r-porridge",
    title: "Porridge",
    servings: 2,
    totalMinutes: 10,
    isCatalog: false,
    ingredients: [
      { name: "Oats", quantity: { amount: 200, unit: "g" as const }, product: oats },
      { name: "Salt", quantity: null, product: null },
    ],
  };
  const meal = (
    id: string,
    servings: number,
    recipe: PlannedMeal["recipe"] = porridge,
  ): PlannedMeal => ({
    id,
    date: "2026-12-02",
    mealSlotId: "s-breakfast",
    position: 0,
    servings,
    recipe,
  });

  it("sums Nutrition per serving times each Planned Meal's Servings", () => {
    // 100 g oats per serving: 380 kcal; 1 + 3 Servings planned that day.
    const day = plannedDayNutrition([meal("a", 1), meal("b", 3)]);

    expect(day.total.calories).toBeCloseTo(1520);
    expect(day.total.protein).toBeCloseTo(52);
  });

  it("is zero with nothing left out for a day without Planned Meals", () => {
    expect(plannedDayNutrition([])).toEqual({
      total: { calories: 0, protein: 0, fat: 0, carbs: 0 },
      excluded: [],
      notLoaded: [],
    });
  });

  it("names each left-out Ingredient once per Recipe", () => {
    const day = plannedDayNutrition([meal("a", 1), meal("b", 2)]);

    expect(day.excluded).toEqual([
      { recipe: porridge, ingredient: porridge.ingredients[1], reason: "no-product" },
    ]);
  });

  it("lists Planned Meals whose Recipe isn't on the device instead of counting them", () => {
    const unknown = meal("c", 2, { ...porridge, id: "r-other", ingredients: null });

    const day = plannedDayNutrition([meal("a", 1), unknown]);

    expect(day.total.calories).toBeCloseTo(380);
    expect(day.notLoaded).toEqual([unknown]);
  });
});
