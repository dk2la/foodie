import type { ImportDraftContent } from "@foodie/shared";
import { index, jsonb, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { households } from "./households.js";

/**
 * Import Draft: an Import's result awaiting the user's review, not yet a Personal Recipe.
 * Stored whole as JSON: it is read and written only as one piece and may not be a valid
 * Recipe yet. Deleted once confirmed or discarded, and with its Household (ADR 0017).
 */
export const importDrafts = pgTable(
  "import_drafts",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    content: jsonb().$type<ImportDraftContent>().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_drafts_household_id_idx").on(t.householdId)],
);
