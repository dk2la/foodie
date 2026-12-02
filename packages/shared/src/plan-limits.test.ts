import { describe, expect, it } from "vitest";
import { safeMinimumCalories } from "./daily-targets.js";
import { planDayProblems } from "./plan-limits.js";

const day = (date: string, calories: number) => ({
  date,
  total: { calories, protein: 0, fat: 0, carbs: 0 },
});

describe("safeMinimumCalories", () => {
  it("is 1200 kcal for women, 1500 for men, and 1500 when the sex is unknown", () => {
    expect(safeMinimumCalories("female")).toBe(1200);
    expect(safeMinimumCalories("male")).toBe(1500);
    expect(safeMinimumCalories(null)).toBe(1500);
  });
});

describe("planDayProblems", () => {
  it("passes days at or above the safe minimum without Daily Targets", () => {
    expect(
      planDayProblems([day("2026-12-10", 1500)], { minimumCalories: 1500, dailyTargets: null }),
    ).toEqual([]);
  });

  it("flags a day below the safe minimum", () => {
    expect(
      planDayProblems([day("2026-12-10", 1600), day("2026-12-11", 1100.4)], {
        minimumCalories: 1200,
        dailyTargets: null,
      }),
    ).toEqual([{ date: "2026-12-11", kind: "below_safe_minimum", calories: 1100, minimum: 1200 }]);
  });

  it("flags a day clearly under the Daily Targets, not one close to or over them", () => {
    const dailyTargets = { calories: 2000, protein: 120, fat: 60, carbs: 230 };
    expect(
      planDayProblems([day("2026-12-10", 1700), day("2026-12-11", 1850), day("2026-12-12", 2600)], {
        minimumCalories: 1200,
        dailyTargets,
      }),
    ).toEqual([{ date: "2026-12-10", kind: "under_daily_targets", calories: 1700, target: 2000 }]);
  });
});
