import { describe, expect, it } from "vitest";
import { targetProgress } from "./target-progress.js";

const targets = { calories: 2000, protein: 120, fat: 60, carbs: 240 };

describe("targetProgress", () => {
  it("gives each nutrient's share of its Daily Target", () => {
    const progress = targetProgress({ calories: 1000, protein: 120, fat: 90, carbs: 0 }, targets);

    expect(progress.calories).toMatchObject({ value: 1000, target: 2000, share: 0.5 });
    expect(progress.protein.share).toBe(1);
    expect(progress.fat.share).toBe(1.5);
    expect(progress.carbs.share).toBe(0);
  });

  it.each([
    [1790, "under"],
    [1800, "on_target"],
    [2200, "on_target"],
    [2210, "over"],
  ] as const)("marks %i kcal of 2000 as %s (calories within 10%%)", (calories, status) => {
    const progress = targetProgress({ ...targets, calories }, targets);
    expect(progress.calories.status).toBe(status);
    expect(progress.day).toBe(status);
  });

  it.each([
    [95, "under"],
    [96, "on_target"],
    [144, "on_target"],
    [145, "over"],
  ] as const)("marks %i g protein of 120 as %s (macros within 20%%)", (protein, status) => {
    expect(targetProgress({ ...targets, protein }, targets).protein.status).toBe(status);
  });

  it("marks the day by its calories", () => {
    const progress = targetProgress({ ...targets, fat: 200 }, targets);

    expect(progress.fat.status).toBe("over");
    expect(progress.day).toBe("on_target");
  });
});
