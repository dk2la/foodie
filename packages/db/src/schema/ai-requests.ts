import {
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";

// ADR 0008, ADR 0025: every request to a language model is logged with its cost, so the owner
// sees AI cost per User and Quotas can be checked against it. The AI Budget counts `ai_spend_days`.

/** One request the AI gateway sent to a model. Deleted with its User (ADR 0017). */
export const aiRequests = pgTable(
  "ai_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The AI task, e.g. `recipe-translation` (AI_TASKS in the API). */
    task: text().notNull(),
    /** OpenRouter model id the request went to, e.g. `google/gemini-2.5-flash`. */
    model: text().notNull(),
    inputTokens: integer().notNull(),
    outputTokens: integer().notNull(),
    /** What OpenRouter charged, in US dollars; 0 when it reported no cost. */
    costUsd: numeric({ precision: 12, scale: 6, mode: "number" }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Quotas count a User's requests per task and period; the owner queries by time.
    index("ai_requests_user_id_task_created_at_idx").on(t.userId, t.task, t.createdAt),
    index("ai_requests_created_at_idx").on(t.createdAt),
  ],
);

/**
 * AI spending per UTC day and task, with no User in it: the AI Budget sums a month of it.
 * Shared data that survives account deletion (ADR 0017, ADR 0029), so deleting an account
 * cannot lower the month's spending that `ai_requests` alone would show.
 */
export const aiSpendDays = pgTable(
  "ai_spend_days",
  {
    day: date({ mode: "string" }).notNull(),
    task: text().notNull(),
    requests: integer().notNull(),
    costUsd: numeric({ precision: 14, scale: 6, mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.task] })],
);
