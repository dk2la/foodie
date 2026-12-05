import type { DailyTargets } from "./daily-targets.js";
import type { Nutrition } from "./nutrition.js";
import { targetProgress } from "./target-progress.js";

// Safe limits of a proposed Meal Plan (ADR 0006): checked by code before the User sees it.

/** Why a day of a proposed Meal Plan is not safe to suggest. */
export type PlanDayProblem =
  /** Fewer calories than anyone should eat without medical supervision. */
  | { date: string; kind: "below_safe_minimum"; calories: number; minimum: number }
  /**
   * Clearly under the Daily Targets: they already hold the safest pace (ADR 0006), so eating
   * less would lose weight faster than is safe.
   */
  | { date: string; kind: "under_daily_targets"; calories: number; target: number };

export function planDayProblems(
  days: readonly { date: string; total: Nutrition }[],
  limits: { minimumCalories: number; dailyTargets: DailyTargets | null },
): PlanDayProblem[] {
  return days.flatMap(({ date, total }): PlanDayProblem[] => {
    const calories = Math.round(total.calories);
    if (total.calories < limits.minimumCalories) {
      return [{ date, kind: "below_safe_minimum", calories, minimum: limits.minimumCalories }];
    }
    const targets = limits.dailyTargets;
    if (targets && targetProgress(total, targets).day === "under") {
      return [{ date, kind: "under_daily_targets", calories, target: targets.calories }];
    }
    return [];
  });
}
