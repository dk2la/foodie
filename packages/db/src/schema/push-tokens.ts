import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth.js";

/**
 * A device's Expo push token, registered for the User signed in on it (ADR 0055). A token is one
 * device, so registering it again moves it to the current User. Removed when the push service
 * says the device is gone, when the app unregisters it, and with the User (ADR 0017).
 */
export const pushTokens = pgTable(
  "push_tokens",
  {
    token: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_tokens_user_id_idx").on(t.userId)],
);
