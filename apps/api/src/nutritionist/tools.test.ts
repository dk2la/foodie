import type { Db } from "@foodie/db";
import { describe, expect, it } from "vitest";
import { safetyOf } from "./safety.js";
import { nutritionistTools } from "./tools.js";

const health: NonNullable<Parameters<typeof safetyOf>[0]> = {
  sex: null,
  age: 30,
  redFlags: [],
  dietType: null,
  allergies: [],
};

const toolsFor = (h: Parameters<typeof safetyOf>[0]) =>
  Object.keys(
    nutritionistTools({
      db: {} as Db,
      householdId: "h",
      language: "en",
      today: "2026-12-02",
      safety: safetyOf(h),
      dailyTargets: null,
      propose: () => ({ id: "p" }),
    }),
  ).sort();

describe("nutritionistTools", () => {
  it("offers the Meal Plan tools without a Red Flag", () => {
    expect(toolsFor(health)).toEqual([
      "build_meal_plan",
      "create_recipe",
      "find_recipes",
      "replace_planned_meal",
    ]);
    expect(toolsFor(null)).toContain("build_meal_plan");
  });

  it("offers no tool that changes the Meal Plan on a Red Flag, age under 18 included", () => {
    expect(toolsFor({ ...health, redFlags: ["kidney_disease"] })).toEqual([
      "create_recipe",
      "find_recipes",
    ]);
    expect(toolsFor({ ...health, age: 16 })).not.toContain("build_meal_plan");
  });
});
