import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Counters for public endpoints that need a limit, such as website account deletion
 * (ADR 0069): one row per key (a hash of an email or IP address) and fixed window. Holds no
 * User, and rows whose window has long passed are pruned.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  windowStart: timestamp({ withTimezone: true }).notNull(),
  count: integer().notNull(),
});
