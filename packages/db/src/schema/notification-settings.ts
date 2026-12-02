import { boolean, jsonb, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth.js";

/**
 * A User's notification settings (ADR 0063); no row means the defaults
 * (DEFAULT_NOTIFICATION_SETTINGS in @foodie/shared). Times are minutes after local midnight.
 * Deleted with the User (ADR 0017).
 */
export const notificationSettings = pgTable("notification_settings", {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  stepTimer: boolean().notNull(),
  planStartsTomorrow: boolean().notNull(),
  planStartsTomorrowAt: smallint().notNull(),
  importReady: boolean().notNull(),
  mealReminder: boolean().notNull(),
  /** Meal Slot id → reminder time. */
  mealTimes: jsonb().$type<Record<string, number>>().notNull(),
  nextWeekPlan: boolean().notNull(),
  nextWeekPlanAt: smallint().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
