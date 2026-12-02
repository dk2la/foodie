import { describe, expect, it } from "vitest";
import { mealSlotInputSchema, mealSlotOrderSchema, removeMealSlotSchema } from "./meal-slots.js";

const id = "6f1c1e1e-1111-4111-8111-111111111111";
const other = "6f1c1e1e-2222-4222-8222-222222222222";

describe("Meal Slot edits", () => {
  it("trims a name and refuses a blank or too long one", () => {
    expect(mealSlotInputSchema.parse({ name: "  Brunch " })).toEqual({ name: "Brunch" });
    expect(mealSlotInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(mealSlotInputSchema.safeParse({ name: "x".repeat(41) }).success).toBe(false);
  });

  it("refuses an order that repeats an id", () => {
    expect(mealSlotOrderSchema.safeParse({ ids: [id, other] }).success).toBe(true);
    expect(mealSlotOrderSchema.safeParse({ ids: [id, id] }).success).toBe(false);
    expect(mealSlotOrderSchema.safeParse({ ids: [] }).success).toBe(false);
  });

  it("needs a target to move Planned Meals, and only then", () => {
    expect(removeMealSlotSchema.safeParse({}).success).toBe(true);
    expect(removeMealSlotSchema.safeParse({ plannedMeals: "delete" }).success).toBe(true);
    expect(removeMealSlotSchema.safeParse({ plannedMeals: "move", to: id }).success).toBe(true);
    expect(removeMealSlotSchema.safeParse({ plannedMeals: "move" }).success).toBe(false);
    expect(removeMealSlotSchema.safeParse({ plannedMeals: "delete", to: id }).success).toBe(false);
    expect(removeMealSlotSchema.safeParse({ to: id }).success).toBe(false);
  });
});
