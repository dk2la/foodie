import { z } from "zod";

// Editing the Household's Meal Slots: rename, add, reorder, remove (ADR 0038).

/** The longest Meal Slot name. */
export const MEAL_SLOT_NAME_MAX = 40;

/** A Meal Slot name the user typed: trimmed, not blank. */
export const mealSlotNameSchema = z.string().trim().min(1).max(MEAL_SLOT_NAME_MAX);

/** A Meal Slot to add or rename. */
export const mealSlotInputSchema = z.object({ name: mealSlotNameSchema });
export type MealSlotInput = z.input<typeof mealSlotInputSchema>;

/** The Household's Meal Slot ids in their new order: each of them exactly once. */
export const mealSlotOrderSchema = z.object({
  ids: z
    .array(z.uuid())
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, "must not repeat an id"),
});

/**
 * What to do with the Planned Meals in a Meal Slot being removed: delete them, or move them to
 * the Meal Slot `to` (each joins the end of that Meal Slot on its date). Leave it out when the
 * Meal Slot has none; the API refuses to remove one that has Planned Meals without it.
 */
export const removeMealSlotSchema = z
  .object({
    plannedMeals: z.enum(["delete", "move"]).optional(),
    to: z.uuid().optional(),
  })
  .refine((r) => (r.plannedMeals === "move") === (r.to !== undefined), {
    message: "`to` is required to move the Planned Meals, and only then",
  });
export type RemoveMealSlot = z.input<typeof removeMealSlotSchema>;
