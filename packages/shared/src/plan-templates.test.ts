import { describe, expect, it } from "vitest";
import { daysBetween } from "./meal-plan.js";
import { applyPlanTemplateSchema, savePlanTemplateSchema } from "./plan-templates.js";

describe("daysBetween", () => {
  it("counts calendar days, across months and DST", () => {
    expect(daysBetween("2026-12-02", "2026-12-02")).toBe(0);
    expect(daysBetween("2026-03-28", "2026-04-02")).toBe(5);
    expect(daysBetween("2026-12-31", "2026-12-30")).toBe(-1);
  });
});

describe("savePlanTemplateSchema", () => {
  it("takes a trimmed name and a Meal Plan date range", () => {
    expect(
      savePlanTemplateSchema.parse({ name: "  Week A ", from: "2026-12-07", to: "2026-12-13" }),
    ).toEqual({ name: "Week A", from: "2026-12-07", to: "2026-12-13" });
  });

  it("refuses a blank name or a reversed range", () => {
    expect(
      savePlanTemplateSchema.safeParse({ name: " ", from: "2026-12-07", to: "2026-12-13" }).success,
    ).toBe(false);
    expect(
      savePlanTemplateSchema.safeParse({ name: "A", from: "2026-12-13", to: "2026-12-07" }).success,
    ).toBe(false);
  });
});

describe("applyPlanTemplateSchema", () => {
  it("needs a start date and add or replace", () => {
    expect(applyPlanTemplateSchema.safeParse({ start: "2026-12-14", mode: "add" }).success).toBe(
      true,
    );
    expect(applyPlanTemplateSchema.safeParse({ start: "2026-12-14", mode: "merge" }).success).toBe(
      false,
    );
  });
});
