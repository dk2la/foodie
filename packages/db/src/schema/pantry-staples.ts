import { boolean, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { products } from "./products.js";

/**
 * A Household's own Pantry Staple mark on a Product, overriding the Product's default
 * (`products.pantry_staple`). Edits are last-write-wins by `changedAt` (ADR 0015), so they can be
 * queued offline. ADR 0056.
 */
export const pantryStaples = pgTable(
  "pantry_staples",
  {
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    pantryStaple: boolean().notNull(),
    changedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.productId] })],
);
