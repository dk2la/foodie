import { z } from "zod";
import { isoDateSchema, mealPlanRangeSchema } from "./meal-plan.js";

// Plan Templates: a date range of the Meal Plan saved without dates, applied to other dates
// (ADR 0054).

/** The longest Plan Template name. */
export const PLAN_TEMPLATE_NAME_MAX = 60;

/** A Plan Template name the user typed: trimmed, not blank. */
export const planTemplateNameSchema = z.string().trim().min(1).max(PLAN_TEMPLATE_NAME_MAX);

/** Saves the Planned Meals from `from` to `to` (inclusive, as for the Meal Plan) as a template. */
export const savePlanTemplateSchema = z
  .object({ name: planTemplateNameSchema })
  .and(mealPlanRangeSchema);
export type SavePlanTemplate = z.input<typeof savePlanTemplateSchema>;

export const renamePlanTemplateSchema = z.object({ name: planTemplateNameSchema });

/**
 * How applying treats Planned Meals already in the target dates: "add" keeps them and puts the
 * template's after them in each Meal Slot; "replace" removes them first.
 */
export const PLAN_TEMPLATE_APPLY_MODES = ["add", "replace"] as const;
export type PlanTemplateApplyMode = (typeof PLAN_TEMPLATE_APPLY_MODES)[number];

/** Applies a template from `start`: its first day lands on `start`. */
export const applyPlanTemplateSchema = z.object({
  start: isoDateSchema,
  mode: z.enum(PLAN_TEMPLATE_APPLY_MODES),
});
export type ApplyPlanTemplate = z.input<typeof applyPlanTemplateSchema>;

/** Plan Template: a name, how many days it spans and how many Planned Meals it holds. */
export type PlanTemplate = { id: string; name: string; days: number; meals: number };

/** The dates a template was applied to (inclusive) and how many Planned Meals it added. */
export type AppliedPlanTemplate = { from: string; to: string; added: number };
