import { type Db, schema } from "@foodie/db";
import {
  type AiImportAnswer,
  aiImportAnswerSchema,
  type ImportDraftContent,
  type ImportJob,
  type ImportJobError,
  type Language,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, eq } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AiBudgetError, AiFailedError, type AiGateway, AiQuotaError } from "../ai.js";
import { analytics } from "../analytics.js";
import type { CallerEnv } from "../caller.js";
import { LANGUAGE_NAMES } from "../language.js";
import { PRO_REQUIRED } from "../pro.js";
import { isUuid, need, requestLanguage } from "../recipes.js";
import { matchProduct } from "../site-import/site-import.js";
import type { ImportJobRunner, ImportQueue } from "./import-queue.js";
import { giveBackTrialImport, type ImportAccessEnv, insertImportJob } from "./trial-imports.js";

// AI Import from pasted text (ADR 0045): the route stores an import job and enqueues it; the
// job asks the model for the Recipe in the User's UI language through the AI gateway, matches
// its Ingredients to Products like Site Import, and saves an Import Draft for review.

const { importDrafts, importJobs } = schema;

/** The longest text accepted, in characters: a long recipe post with room to spare. */
export const MAX_IMPORT_TEXT = 20_000;

/** A job still `processing` after this long is shown as failed: its instance was lost. */
export const IMPORT_JOB_TIMEOUT_MS = 5 * 60_000;

export type AiImportDeps = {
  /** `aiImportAccess(...)`: lets through Pro, or a User with Trial Imports left. */
  requireAccess: MiddlewareHandler<ImportAccessEnv>;
  /** Null without OPENROUTER_API_KEY: starting an AI Import answers 503. */
  ai: AiGateway | null;
  queue: ImportQueue;
};

/** `POST /imports/ai/text` starts an AI Import, `GET /imports/ai/jobs/:id` follows it. Mounted behind `authed`. */
export function aiImportRoutes(db: Db | null, { requireAccess, ai, queue }: AiImportDeps) {
  return new Hono<CallerEnv>()
    .post(
      "/text",
      requireAccess,
      zValidator("json", z.object({ text: z.string().trim().min(1).max(MAX_IMPORT_TEXT) })),
      async (c) => {
        if (!ai) return c.json({ error: "ai is not configured" as const }, 503);
        const { householdId, userId } = c.var.caller;
        // Refuse now, before a job exists, when the job would be refused anyway.
        try {
          await ai.checkLimits({ userId, task: "ai-import" });
        } catch (error) {
          if (error instanceof AiBudgetError) {
            return c.json({ error: "ai_unavailable" as const }, 503);
          }
          if (error instanceof AiQuotaError) {
            const retryAfterSeconds = error.retryAfterSeconds;
            return c.json({ error: "quota_exceeded" as const, retryAfterSeconds }, 429, {
              "Retry-After": String(retryAfterSeconds),
            });
          }
          throw error;
        }
        const language = await requestLanguage(need(db), userId, c.req.header("accept-language"));
        const row = await insertImportJob(need(db), c.var.importAccess, {
          householdId,
          userId,
          input: c.req.valid("json").text,
          language,
        });
        // The last Trial Import went to a start running at the same time.
        if (!row) return c.json({ error: PRO_REQUIRED, feature: "ai-import" as const }, 403);
        await queue.enqueue(row.id);
        return c.json(toJob(row), 202);
      },
    )
    .get("/jobs/:id", async (c) => {
      const id = c.req.param("id");
      const [row] = isUuid(id)
        ? await need(db)
            .select()
            .from(importJobs)
            .where(and(eq(importJobs.id, id), eq(importJobs.householdId, c.var.caller.householdId)))
        : [];
      if (!row) return c.json({ error: "not found" as const }, 404);
      // A lost job is failed for good, which gives its Trial Import back.
      if (isLost(row)) await fail(need(db), row.id, "failed");
      return c.json(toJob(row), 200);
    });
}

type JobRow = typeof importJobs.$inferSelect;

function isLost(row: JobRow) {
  return (
    row.status === "processing" && Date.now() - row.createdAt.getTime() > IMPORT_JOB_TIMEOUT_MS
  );
}

function toJob(row: JobRow): ImportJob {
  const lost = isLost(row);
  return {
    id: row.id,
    status: lost ? "failed" : row.status,
    draftId: row.draftId,
    error: lost ? "failed" : row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Runs import jobs: what the queue calls. A job that is not `processing` is left alone. */
export function importJobRunner(db: Db, ai: AiGateway | null): ImportJobRunner {
  return async (jobId) => {
    const [job] = await db
      .select()
      .from(importJobs)
      .where(and(eq(importJobs.id, jobId), eq(importJobs.status, "processing")));
    if (!job) return;
    const language = job.language as Language;

    let answer: AiImportAnswer;
    try {
      if (!ai || !job.input) throw new AiFailedError("AI Import cannot run");
      answer = await ai.generateObject({
        userId: job.userId,
        task: "ai-import",
        schema: aiImportAnswerSchema,
        system: systemPrompt(language),
        prompt: job.input,
      });
    } catch (error) {
      if (error instanceof AiBudgetError) return fail(db, jobId, "ai_unavailable");
      if (error instanceof AiQuotaError) return fail(db, jobId, "quota_exceeded");
      // A failed model call, or anything else: the job must not stay `processing`.
      if (!(error instanceof AiFailedError)) console.error(`Import job ${jobId} failed`, error);
      Sentry.captureException(error);
      return fail(db, jobId, "failed");
    }
    if (!answer.recipe) return fail(db, jobId, "no_recipe");

    const content = await draftFrom(db, answer.recipe, language);
    const ready = await db.transaction(async (tx) => {
      const [draft] = await tx
        .insert(importDrafts)
        .values({ householdId: job.householdId, content })
        .returning({ id: importDrafts.id });
      if (!draft) throw new Error("Import Draft insert returned no row");
      const finished = await tx
        .update(importJobs)
        .set({ status: "ready", draftId: draft.id, input: null, finishedAt: new Date() })
        .where(and(eq(importJobs.id, jobId), eq(importJobs.status, "processing")))
        .returning({ id: importJobs.id });
      // Another run of the same job finished first: keep its draft only.
      if (finished.length === 0) await tx.delete(importDrafts).where(eq(importDrafts.id, draft.id));
      return finished.length > 0;
    });
    if (ready) {
      await analytics.track(job.userId, "import_finished", { source: "text", outcome: "draft" });
    }
  };
}

/** Marks a `processing` job failed; a failed import does not use up a Trial Import. */
async function fail(db: Db, jobId: string, error: ImportJobError) {
  const failed = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(importJobs)
      .set({ status: "failed", error, input: null, finishedAt: new Date() })
      .where(and(eq(importJobs.id, jobId), eq(importJobs.status, "processing")))
      .returning({ userId: importJobs.userId, trial: importJobs.trial });
    if (row?.trial) await giveBackTrialImport(tx, row.userId);
    return row;
  });
  if (failed)
    await analytics.track(failed.userId, "import_finished", { source: "text", outcome: error });
}

function systemPrompt(language: Language): string {
  const name = LANGUAGE_NAMES[language];
  return [
    "You turn text a user pasted (a recipe post, a chat answer, notes) into a structured cooking recipe.",
    `Write every text field in ${name}, translating from the source language where needed. Keep each ingredient's "line" exactly as the text wrote it.`,
    'If the text contains no recipe, answer {"recipe": null}. Never invent a recipe the text does not contain; leave a field null when the text does not say.',
    "Use metric units only: g, kg, ml, l, tsp, tbsp, or pcs for countable items. Convert cups, ounces, pounds and other units to metric. Leave amount and unit null for amounts like 'to taste'.",
    'An ingredient\'s "name" is the plain food to look up in a food database, e.g. "yellow onion"; preparation such as "finely chopped" goes into "note".',
    "Group ingredients only when the text does; otherwise use one group with name null.",
    'Each step is one cooking action. Set "timerSeconds" when the step states a duration to wait, and "ingredientNumbers" to the 1-based positions, counted across all groups, of the ingredients the step uses.',
    "Times are whole minutes; servings is the number of portions.",
  ].join("\n");
}

/** The model's Recipe as an Import Draft, its Ingredients matched to Products in `language`. */
async function draftFrom(
  db: Db,
  recipe: NonNullable<AiImportAnswer["recipe"]>,
  language: Language,
): Promise<ImportDraftContent> {
  let position = 0;
  const ingredientGroups: ImportDraftContent["ingredientGroups"] = [];
  for (const group of recipe.ingredientGroups) {
    const ingredients: ImportDraftContent["ingredientGroups"][number]["ingredients"] = [];
    for (const { line, name, amount, unit, note } of group.ingredients) {
      position += 1;
      ingredients.push({
        key: `i${position}`,
        line,
        name,
        quantity: amount !== null && unit !== null ? { amount, unit } : null,
        note,
        ...(await matchProduct(db, name, language)),
      });
    }
    if (ingredients.length > 0) ingredientGroups.push({ name: group.name, ingredients });
  }
  return {
    source: { url: null, author: recipe.author },
    title: recipe.title,
    description: recipe.description,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    totalMinutes: recipe.totalMinutes,
    cuisine: recipe.cuisine,
    ingredientGroups,
    steps: recipe.steps.map(({ text, timerSeconds, ingredientNumbers }) => ({
      text,
      timerSeconds,
      ingredientKeys: [...new Set(ingredientNumbers)]
        .filter((n) => n >= 1 && n <= position)
        .map((n) => `i${n}`),
    })),
  };
}
