import { SHOPPING_ITEM_KINDS } from "@foodie/shared";
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { products } from "./products.js";

// The Shopping List belongs to a Household (ADR 0007) and goes with it (ADR 0017). ADR 0051.

/** The Household's one Shopping List: the date range it was built for. */
export const shoppingLists = pgTable("shopping_lists", {
  householdId: uuid()
    .primaryKey()
    .references(() => households.id, { onDelete: "cascade" }),
  /** First and last date of the range, inclusive, without a time zone. */
  fromDate: date({ mode: "string" }).notNull(),
  toDate: date({ mode: "string" }).notNull(),
  builtAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * Shopping Item: the total of one Product, or an unmatched Ingredient as it was written.
 * Quantities are stored unrounded, in g, ml or pcs for a Product's total.
 */
export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => shoppingLists.householdId, { onDelete: "cascade" }),
    position: integer().notNull(),
    kind: text({ enum: SHOPPING_ITEM_KINDS }).notNull(),
    /** The Product summed; null for an unmatched Ingredient (or a Product since deleted). */
    productId: uuid().references(() => products.id, { onDelete: "set null" }),
    /**
     * The unmatched Ingredient as written; for a Product, its name when the list was built,
     * shown only if the Product is gone (its name is read in the UI language).
     */
    name: text().notNull(),
    /** Both null when no quantity is known ("salt to taste"). One of UNITS in @foodie/shared. */
    amount: real(),
    unit: text(),
    approximate: boolean().notNull().default(false),
    pieces: real(),
    /** The bought checkmark (ADR 0052). */
    bought: boolean().notNull().default(false),
    /** When the checkmark was last set on a device (ADR 0015); null until it is first set. */
    changedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("shopping_items_household_id_idx").on(t.householdId)],
);
