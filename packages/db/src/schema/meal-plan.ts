import { date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { recipes } from "./recipes.js";

// The Meal Plan belongs to a Household (ADR 0007) and goes with it (ADR 0017). ADR 0031.

/** Meal Slot. A default one has `default_name` and a null `name`; the app translates it. */
export const mealSlots = pgTable(
  "meal_slots",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** The name the user gave; null for a default Meal Slot not renamed. */
    name: text(),
    /** "breakfast" | "lunch" | "dinner" | "snack" (DEFAULT_MEAL_SLOTS in @foodie/shared). */
    defaultName: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("meal_slots_household_id_idx").on(t.householdId)],
);

/** Planned Meal: a Recipe in a Meal Slot on a date, with its own Servings. */
export const plannedMeals = pgTable(
  "planned_meals",
  {
    /** Picked by the app, so an add replayed from the offline queue is saved once. */
    id: uuid().primaryKey(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    mealSlotId: uuid()
      .notNull()
      .references(() => mealSlots.id, { onDelete: "cascade" }),
    /** A Personal or Catalog Recipe. */
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    /** Calendar date without a time zone. */
    date: date({ mode: "string" }).notNull(),
    servings: integer().notNull(),
    /** Order among the Planned Meals of the same Meal Slot and date. */
    position: integer().notNull(),
    /**
     * When the latest applied edit (Servings, move) was made on the device; null until edited.
     * Older edits are ignored (ADR 0015, ADR 0037).
     */
    changedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("planned_meals_household_id_date_idx").on(t.householdId, t.date),
    index("planned_meals_meal_slot_id_idx").on(t.mealSlotId),
    index("planned_meals_recipe_id_idx").on(t.recipeId),
  ],
);
