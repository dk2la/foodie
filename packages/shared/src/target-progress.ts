import type { DailyTargets } from "./daily-targets.js";
import type { Nutrition } from "./nutrition.js";

// Daily Nutrition against Daily Targets (ADR 0006: plain code, no model).

/** Where a value is against its target: clearly below, close enough, or clearly above. */
export type TargetStatus = "under" | "on_target" | "over";

export type NutrientProgress = {
  value: number;
  target: number;
  /** value / target: 1 is exactly on target. */
  share: number;
  status: TargetStatus;
};

/**
 * How far a day may stray and still count as on target. Calories are what decides a Goal, so
 * they get the tighter band; a single day's macros swing more with what is cooked.
 */
const TOLERANCE = { calories: 0.1, protein: 0.2, fat: 0.2, carbs: 0.2 } as const;

/** Daily Nutrition against Daily Targets, per nutrient and for the day (by its calories). */
export function targetProgress(
  nutrition: Nutrition,
  targets: DailyTargets,
): Record<keyof Nutrition, NutrientProgress> & { day: TargetStatus } {
  const progress = (key: keyof Nutrition): NutrientProgress => {
    const value = nutrition[key];
    const target = targets[key];
    const share = target > 0 ? value / target : 0;
    const status =
      share < 1 - TOLERANCE[key] ? "under" : share > 1 + TOLERANCE[key] ? "over" : "on_target";
    return { value, target, share, status };
  };
  const calories = progress("calories");
  return {
    calories,
    protein: progress("protein"),
    fat: progress("fat"),
    carbs: progress("carbs"),
    day: calories.status,
  };
}
