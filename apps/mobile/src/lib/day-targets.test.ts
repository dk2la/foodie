import type { DailyTargetsResult } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { dayTargetsView } from "./day-targets";

const targets = { calories: 2000, protein: 120, fat: 60, carbs: 240 };
const ok: DailyTargetsResult = {
  status: "ok",
  targets,
  formula: "mifflin_st_jeor",
  bmr: 1600,
  tdee: 2400,
  weeklyChangeKg: -0.5,
  limitsApplied: [],
};

describe("dayTargetsView", () => {
  it("compares with the Daily Targets when they are computed", () => {
    expect(dayTargetsView({ consented: true, dailyTargets: ok })).toEqual({
      kind: "targets",
      targets,
    });
  });

  it("asks to fill in the Health Profile without consent or with missing fields", () => {
    expect(dayTargetsView(null)).toEqual({ kind: "fill_in_profile" });
    expect(dayTargetsView({ consented: false, dailyTargets: ok })).toEqual({
      kind: "fill_in_profile",
    });
    expect(
      dayTargetsView({ consented: true, dailyTargets: { status: "incomplete", missing: ["age"] } }),
    ).toEqual({ kind: "fill_in_profile" });
  });

  it("shows totals only on a Red Flag, when just cooking, or before the profile loads", () => {
    expect(
      dayTargetsView({
        consented: true,
        dailyTargets: { status: "red_flags", redFlags: ["diabetes"] },
      }),
    ).toEqual({ kind: "totals_only" });
    expect(dayTargetsView({ consented: true, dailyTargets: { status: "just_cook" } })).toEqual({
      kind: "totals_only",
    });
    expect(dayTargetsView(undefined)).toEqual({ kind: "totals_only" });
  });
});
