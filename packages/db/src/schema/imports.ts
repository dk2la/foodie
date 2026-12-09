import type {
  ImportDraftContent,
  ImportJobError,
  ImportJobKind,
  ImportJobStatus,
} from "@foodie/shared";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";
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

/**
 * An AI Import running in the background (ADR 0010, ADR 0045, ADR 0052): created
 * `processing`, then `ready` with its Import Draft or `failed` with a reason. Pasted text is
 * kept only until the job finishes. Deleted with its Household or User (ADR 0017).
 */
export const importJobs = pgTable(
  "import_jobs",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Who started it: the AI cost and Quotas count against them. */
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Started with a Trial Import (no Pro): failing gives it back to the User. */
    trial: boolean().notNull().default(false),
    kind: text().$type<ImportJobKind>().notNull().default("text"),
    /** The video link of a video import, kept to show the job and as the Recipe's Source. */
    sourceUrl: text(),
    status: text().$type<ImportJobStatus>().notNull().default("processing"),
    /** The pasted text of a text import; null once the job has finished. */
    input: text(),
    /** The UI language the Recipe is written in. */
    language: text().notNull(),
    /** The Import Draft of a ready job, until it is confirmed or discarded. */
    draftId: uuid().references(() => importDrafts.id, { onDelete: "set null" }),
    error: text().$type<ImportJobError>(),
    /** Runs the worker started (ADR 0067 §3): SQS gives a job `IMPORT_JOB_ATTEMPTS` deliveries. */
    attempts: integer().notNull().default(0),
    /** When the latest run started; null until the worker claims the job. */
    startedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("import_jobs_household_id_idx").on(t.householdId),
    index("import_jobs_user_id_idx").on(t.userId),
  ],
);

/**
 * Trial Imports used by Users whose account is gone, kept under a one-way hash (HMAC) of each
 * sign-in they had linked: Apple or Google `sub`, or the normalized email (ADR 0068). Linking
 * the same sign-in again applies the count, so deleting the account gives no new Trial Imports.
 * Holds no User: account deletion leaves it alone.
 */
export const usedTrialImports = pgTable("used_trial_imports", {
  identityHash: text().primaryKey(),
  used: integer().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
