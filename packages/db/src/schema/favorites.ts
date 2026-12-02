import { boolean, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { recipes } from "./recipes.js";

/**
 * Favorite: a Household's mark on a Catalog Recipe, which stays unchanged (ADR 0007, ADR 0030).
 * Removing one keeps the row with `favorite` false, so an older add replayed from an offline
 * queue can't bring it back: the latest `changedAt` wins (ADR 0015).
 */
export const favorites = pgTable(
  "favorites",
  {
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    favorite: boolean().notNull(),
    changedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.recipeId] })],
);
