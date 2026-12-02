import { index, integer, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth.js";

// ADR 0008, ADR 0024: every request to a language model is logged with its cost, so the owner
// sees AI cost per User and Quotas and the AI Budget can be checked against it.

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
    // Quotas count a User's requests per task and period; the AI Budget sums a month.
    index("ai_requests_user_id_task_created_at_idx").on(t.userId, t.task, t.createdAt),
    index("ai_requests_created_at_idx").on(t.createdAt),
  ],
);
