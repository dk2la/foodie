import { type Db, schema } from "@foodie/db";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import type { CallerEnv } from "../caller.js";
import { hasEntitlement, PRO_REQUIRED, type ProConfig } from "../pro.js";

// Trial Imports (ADR 0008, ADR 0046): AI Import needs Pro, except for 5 lifetime Trial Imports
// per User. Every kind of AI Import (text, video link) starts its job through `insertImportJob`
// behind `aiImportAccess`, so they share one count.

const { importJobs, users } = schema;

/** Trial Imports a User gets for life (GLOSSARY: Trial Import). */
export const TRIAL_IMPORTS = 5;

/** How an AI Import is allowed: Pro (or the feature made free), or one of the User's Trial Imports. */
export type ImportAccess = "pro" | "trial";

export type ImportAccessEnv = {
  Variables: CallerEnv["Variables"] & { importAccess: ImportAccess };
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Trial Imports the User has left, 0 to `TRIAL_IMPORTS`. */
export async function trialImportsLeft(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ used: users.trialImportsUsed })
    .from(users)
    .where(eq(users.id, userId));
  return Math.max(0, TRIAL_IMPORTS - (row?.used ?? TRIAL_IMPORTS));
}

/**
 * Middleware for a route that starts an AI Import, placed after `requireCaller`: lets through a
 * User with Pro (`importAccess: "pro"`) or with Trial Imports left (`"trial"`), and answers
 * 403 `{ error: "pro_required", feature: "ai-import" }` to anyone else, so the app shows the paywall.
 * It only looks: the Trial Import is taken when the job is stored (`insertImportJob`).
 */
export function aiImportAccess(db: Db | null, pro: ProConfig) {
  return createMiddleware<ImportAccessEnv>(async (c, next) => {
    if (!db) return c.json({ error: "database is not configured" as const }, 503);
    const { userId } = c.var.caller;
    let access: ImportAccess | null = "pro";
    if (!pro.freeFeatures.has("ai-import") && !(await hasEntitlement(db, userId))) {
      access = (await trialImportsLeft(db, userId)) > 0 ? "trial" : null;
    }
    if (!access) return c.json({ error: PRO_REQUIRED, feature: "ai-import" as const }, 403);
    c.set("importAccess", access);
    await next();
  });
}

/**
 * Stores a `processing` import job. With `"trial"` access it takes one of the User's Trial
 * Imports in the same transaction; the conditional update is atomic, so concurrent starts
 * never take more than `TRIAL_IMPORTS`. Returns null when none was left (another start won).
 */
export async function insertImportJob(
  db: Db,
  access: ImportAccess,
  values: Omit<typeof importJobs.$inferInsert, "trial" | "status">,
) {
  return db.transaction(async (tx) => {
    const trial = access === "trial";
    if (trial) {
      const taken = await tx
        .update(users)
        .set({ trialImportsUsed: sql`${users.trialImportsUsed} + 1` })
        .where(and(eq(users.id, values.userId), lt(users.trialImportsUsed, TRIAL_IMPORTS)))
        .returning({ id: users.id });
      if (taken.length === 0) return null;
    }
    const [row] = await tx
      .insert(importJobs)
      .values({ ...values, trial })
      .returning();
    if (!row) throw new Error("Import job insert returned no row");
    return row;
  });
}

/** Gives a failed job's Trial Import back. Call in the transaction that marks the job failed, once. */
export async function giveBackTrialImport(tx: Tx, userId: string) {
  await tx
    .update(users)
    .set({ trialImportsUsed: sql`${users.trialImportsUsed} - 1` })
    .where(and(eq(users.id, userId), gt(users.trialImportsUsed, 0)));
}
