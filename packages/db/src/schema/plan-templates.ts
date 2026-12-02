import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { mealSlots } from "./meal-plan.js";
import { recipes } from "./recipes.js";

// Plan Templates belong to a Household (ADR 0007) and go with it (ADR 0017). ADR 0055.

/** Plan Template: a named run of `days` days of the Meal Plan, without dates. */
export const planTemplates = pgTable(
  "plan_templates",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** How many days it spans, empty days included; at least 1. */
    days: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("plan_templates_household_id_idx").on(t.householdId)],
);

/**
 * A Planned Meal of a template: a day counted from its first (0-based) instead of a date.
 * Removing its Meal Slot or Recipe removes it, as for Planned Meals (ADR 0031).
 */
export const planTemplateMeals = pgTable(
  "plan_template_meals",
  {
    id: uuid().primaryKey().defaultRandom(),
    templateId: uuid()
      .notNull()
      .references(() => planTemplates.id, { onDelete: "cascade" }),
    day: integer().notNull(),
    mealSlotId: uuid()
      .notNull()
      .references(() => mealSlots.id, { onDelete: "cascade" }),
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    servings: integer().notNull(),
    /** Order among the template's meals in the same Meal Slot and day. */
    position: integer().notNull(),
  },
  (t) => [
    index("plan_template_meals_template_id_idx").on(t.templateId),
    index("plan_template_meals_meal_slot_id_idx").on(t.mealSlotId),
    index("plan_template_meals_recipe_id_idx").on(t.recipeId),
  ],
);
