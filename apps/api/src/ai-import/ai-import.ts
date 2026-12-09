import { type Db, schema } from "@foodie/db";
import {
  type AiImportAnswer,
  aiImportAnswerSchema,
  IMPORT_JOB_ATTEMPTS,
  IMPORT_RETRY_WINDOW_SECONDS,
  IMPORT_RUN_TIMEOUT_SECONDS,
  type ImportDraftContent,
  type ImportJob,
  type ImportJobError,
  type ImportJobKind,
  type ImportSource,
  type Language,
  videoPlatformOf,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, desc, eq, gt, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AiBudgetError, AiFailedError, type AiGateway, AiQuotaError } from "../ai.js";
import { analytics } from "../analytics.js";
import type { CallerEnv } from "../caller.js";
import { LANGUAGE_NAMES } from "../language.js";
import { PRO_REQUIRED } from "../pro.js";
import { type Notify, noNotify } from "../push.js";
import { isUuid, requestLanguage } from "../recipes.js";
import { requireDb } from "../require-db.js";
import { matchProduct } from "../site-import/site-import.js";
import { importFailedPush, importReadyPush } from "./import-push.js";
import type { ImportJobRunner, ImportQueue } from "./import-queue.js";
import { giveBackTrialImport, type ImportAccessEnv, insertImportJob } from "./trial-imports.js";
import {
  type AudioFetcher,
  MAX_VIDEO_AUDIO_SECONDS,
  type VideoAudio,
  VideoFetchError,
  type VideoFetcher,
  type VideoInfo,
  VideoTooLongError,
  videoAudioText,
  videoText,
} from "./video.js";

// AI Import (ADR 0045, ADR 0052, ADR 0059): the route stores an import job and enqueues it; the job
// reads its text (pasted, or a video's description and subtitles, else its audio), asks the model for the
// Recipe in the User's UI language through the AI gateway, matches its Ingredients to
// Products like Site Import, and saves an Import Draft for review.

const { importDrafts, importJobs } = schema;

/** The longest text accepted, in characters: a long recipe post with room to spare. */
export const MAX_IMPORT_TEXT = 20_000;

/** How long finished jobs stay in the list of imports (ready ones only while their draft waits). */
export const IMPORT_JOB_LIST_DAYS = 7;

export type AiImportDeps = {
  /** `aiImportAccess(...)`: lets through Pro, or a User with Trial Imports left. */
  requireAccess: MiddlewareHandler<ImportAccessEnv>;
  /** Null without OPENROUTER_API_KEY: starting an AI Import answers 503. */
  ai: AiGateway | null;
  /** Null when no queue is configured (production without SQS): starting answers 503. */
  queue: ImportQueue | null;
};

type NewJob = { kind: ImportJobKind; input: string | null; sourceUrl: string | null };

/**
 * `POST /imports/ai/text` and `POST /imports/ai/video` start an AI Import, `GET
 * /imports/ai/jobs[/:id]` follow them, `DELETE /imports/ai/jobs/:id` dismisses one. Mounted
 * behind `authed`.
 */
export function aiImportRoutes(db: Db | null, { requireAccess, ai, queue }: AiImportDeps) {
  /** Checks the limits, stores the job and enqueues it: 202 with the job, or why not. */
  async function start(c: Context<ImportAccessEnv>, job: NewJob) {
    if (!ai || !queue) return c.json({ error: "ai is not configured" as const }, 503);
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
    const language = await requestLanguage(requireDb(db), userId, c.req.header("accept-language"));
    const row = await insertImportJob(requireDb(db), c.var.importAccess, {
      householdId,
      userId,
      language,
      ...job,
    });
    // The last Trial Import went to a start running at the same time.
    if (!row) return c.json({ error: PRO_REQUIRED, feature: "ai-import" as const }, 403);
    try {
      await queue.enqueue(row.id);
    } catch (error) {
      // A job that never reaches the queue would only time out: fail it now.
      await fail(requireDb(db), row.id, "failed");
      throw error;
    }
    return c.json(toJob(row), 202);
  }

  return new Hono<CallerEnv>()
    .post(
      "/text",
      requireAccess,
      zValidator(
        "json",
        z.object({
          text: z.string().trim().min(1).max(MAX_IMPORT_TEXT),
          // The page or video the text was copied from after its own import failed: the
          // Recipe's Source.
          sourceUrl: z
            .url({ protocol: /^https?$/ })
            .max(2000)
            .optional(),
        }),
      ),
      (c) => {
        const { text, sourceUrl } = c.req.valid("json");
        return start(c, { kind: "text", input: text, sourceUrl: sourceUrl ?? null });
      },
    )
    .post(
      "/video",
      requireAccess,
      zValidator(
        "json",
        z.object({
          url: z
            .url({ protocol: /^https?$/ })
            .max(2000)
            .refine(
              (url) => videoPlatformOf(url) !== null,
              "not a YouTube, TikTok or Instagram link",
            ),
        }),
      ),
      (c) => start(c, { kind: "video", input: null, sourceUrl: c.req.valid("json").url }),
    )
    .get("/jobs", async (c) => {
      const since = new Date(Date.now() - IMPORT_JOB_LIST_DAYS * 24 * 60 * 60 * 1000);
      const rows = await requireDb(db)
        .select()
        .from(importJobs)
        .where(
          and(
            eq(importJobs.householdId, c.var.caller.householdId),
            gt(importJobs.createdAt, since),
            // A ready job is listed while its draft waits; the draft list shows it from then on.
            or(ne(importJobs.status, "ready"), isNotNull(importJobs.draftId)),
          ),
        )
        .orderBy(desc(importJobs.createdAt))
        .limit(50);
      // A lost job is failed for good, which gives its Trial Import back.
      for (const row of rows) if (isLost(row)) await fail(requireDb(db), row.id, "failed");
      return c.json({ jobs: rows.map(toJob) }, 200);
    })
    .get("/jobs/:id", async (c) => {
      const row = await householdJob(c);
      if (!row) return c.json({ error: "not found" as const }, 404);
      // A lost job is failed for good, which gives its Trial Import back.
      if (isLost(row)) await fail(requireDb(db), row.id, "failed");
      return c.json(toJob(row), 200);
    })
    .delete("/jobs/:id", async (c) => {
      const row = await householdJob(c);
      if (!row) return c.json({ error: "not found" as const }, 404);
      // Dismissing does not touch the draft of a ready job: it stays until confirmed or discarded.
      await requireDb(db).delete(importJobs).where(eq(importJobs.id, row.id));
      return c.body(null, 204);
    });

  async function householdJob(c: Context<CallerEnv>) {
    const id = c.req.param("id") ?? "";
    if (!isUuid(id)) return undefined;
    const [row] = await requireDb(db)
      .select()
      .from(importJobs)
      .where(and(eq(importJobs.id, id), eq(importJobs.householdId, c.var.caller.householdId)));
    return row;
  }
}

type JobRow = typeof importJobs.$inferSelect;

/**
 * Whether a `processing` job will never finish (ADR 0067 §3): its last attempt started longer
 * ago than a run may take, or it was created before the whole retry window. A lost job shows as
 * failed and is never run.
 */
function isLost(row: JobRow, now = Date.now()) {
  if (row.status !== "processing") return false;
  if (now - row.createdAt.getTime() > IMPORT_RETRY_WINDOW_SECONDS * 1000) return true;
  return (
    row.attempts >= IMPORT_JOB_ATTEMPTS &&
    row.startedAt !== null &&
    now - row.startedAt.getTime() > IMPORT_RUN_TIMEOUT_SECONDS * 1000
  );
}

function toJob(row: JobRow): ImportJob {
  const lost = isLost(row);
  return {
    id: row.id,
    kind: row.kind,
    sourceUrl: row.sourceUrl,
    status: lost ? "failed" : row.status,
    draftId: row.draftId,
    error: lost ? "failed" : row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

export type ImportJobRunnerDeps = {
  /** Null without OPENROUTER_API_KEY: every job fails. */
  ai: AiGateway | null;
  /** yt-dlp in the worker; the API process has none (`noVideoFetcher`). */
  fetchVideo: VideoFetcher;
  /** yt-dlp and ffmpeg in the worker; the API process has none (`noAudioFetcher`). */
  fetchAudio: AudioFetcher;
  /** Pushes "ready" or "failed" to the User who started the job (ADR 0057); none by default. */
  notify?: Notify;
};

/** How a run ended: the job became ready or failed, or another run had already finished it. */
type RunOutcome = { status: "ready"; draftId: string; title: string } | { status: "failed" } | null;

/**
 * Runs import jobs: what the queue calls (in the worker, or in-process in dev and tests). Each
 * run first claims the job (ADR 0067 §3): one update counts the attempt and notes its start,
 * only while the job is `processing`, has attempts left and is inside the retry window. A job
 * that is finished, failed by the app or lost is not run, so no AI money goes to a result
 * nobody sees. Throws when the database fails, or the model failed with attempts left, so the
 * queue delivers the job again. The User gets a push
 * once their job is ready or failed.
 */
export function importJobRunner(
  db: Db,
  { ai, fetchVideo, fetchAudio, notify = noNotify }: ImportJobRunnerDeps,
): ImportJobRunner {
  return async (jobId) => {
    const claimed = await claim(jobId);
    // Not claimed: a job the app shows as failed is failed for good (its Trial Import back).
    const job = claimed ?? (await lostJob(jobId));
    if (!job) return;
    const outcome = claimed ? await runJob(claimed) : await fail(db, job.id, "failed");
    if (!outcome) return;
    const language = job.language as Language;
    await notify(
      job.userId,
      outcome.status === "ready"
        ? importReadyPush(language, outcome.draftId, outcome.title)
        : importFailedPush(language),
    );
  };

  /** Starts an attempt at the job: the job, or null when it must not run. */
  async function claim(jobId: string): Promise<JobRow | null> {
    const now = new Date();
    const [job] = await db
      .update(importJobs)
      .set({ attempts: sql`${importJobs.attempts} + 1`, startedAt: now })
      .where(
        and(
          eq(importJobs.id, jobId),
          eq(importJobs.status, "processing"),
          lt(importJobs.attempts, IMPORT_JOB_ATTEMPTS),
          // Only while a whole run still ends inside the retry window: a run the app would
          // already show as failed must not spend AI money.
          gt(
            importJobs.createdAt,
            new Date(
              now.getTime() - (IMPORT_RETRY_WINDOW_SECONDS - IMPORT_RUN_TIMEOUT_SECONDS) * 1000,
            ),
          ),
        ),
      )
      .returning();
    return job ?? null;
  }

  /** The job, when it is `processing` but lost (the app shows it as failed); else null. */
  async function lostJob(jobId: string): Promise<JobRow | null> {
    const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
    return job && isLost(job) ? job : null;
  }

  async function runJob(job: JobRow): Promise<RunOutcome> {
    const jobId = job.id;
    const language = job.language as Language;

    let text: string;
    let read: ReadFrom = "text";
    let audio: VideoAudio | undefined;
    // Pasted text keeps the link it was copied from, if the user came from a failed import.
    let source: ImportDraftContent["source"] = { url: job.sourceUrl, author: null };
    if (job.kind === "video") {
      if (!job.sourceUrl) return fail(db, jobId, "failed");
      let video: VideoInfo;
      try {
        video = await fetchVideo(job.sourceUrl);
      } catch (error) {
        return fail(db, jobId, videoFailure(jobId, error));
      }
      source = { url: video.url, author: video.author };
      const videoRead = videoText(video);
      if (videoRead !== null) {
        text = videoRead;
        read = "video";
      } else {
        // Neither description nor subtitles (ADR 0059): the model listens to the audio.
        const seconds = video.durationSeconds;
        if (seconds !== null && seconds > MAX_VIDEO_AUDIO_SECONDS) {
          return fail(db, jobId, "video_too_long");
        }
        // Download nothing when the model would be refused anyway.
        try {
          if (!ai) throw new AiFailedError("AI Import cannot run");
          await ai.checkLimits({ userId: job.userId, task: "ai-import-audio" });
        } catch (error) {
          return fail(db, jobId, aiFailure(jobId, error));
        }
        try {
          audio = await fetchAudio(video.url);
        } catch (error) {
          return fail(db, jobId, videoFailure(jobId, error));
        }
        text = videoAudioText(video);
        read = "audio";
      }
    } else {
      text = job.input ?? "";
    }

    if (!ai || text === "")
      return fail(db, jobId, aiFailure(jobId, new AiFailedError("AI Import cannot run")));
    let answer: AiImportAnswer;
    try {
      answer = await ai.generateObject({
        userId: job.userId,
        task: audio ? "ai-import-audio" : "ai-import",
        schema: aiImportAnswerSchema,
        system: systemPrompt(language, read),
        prompt: text,
        audio,
      });
    } catch (error) {
      // A passing model error: throwing makes SQS deliver the job again while attempts are left
      // (ADR 0067 §3); the last attempt fails it.
      if (error instanceof AiFailedError && job.attempts < IMPORT_JOB_ATTEMPTS) throw error;
      return fail(db, jobId, aiFailure(jobId, error));
    }
    if (!answer.recipe) return fail(db, jobId, "no_recipe");

    const content = await draftFrom(db, answer.recipe, language, source);
    const outcome = await db.transaction(async (tx): Promise<RunOutcome> => {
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
      if (finished.length === 0) {
        await tx.delete(importDrafts).where(eq(importDrafts.id, draft.id));
        return null;
      }
      return { status: "ready", draftId: draft.id, title: content.title };
    });
    if (outcome) {
      await analytics.track(job.userId, "import_finished", {
        source: importSourceOf(job),
        outcome: "draft",
      });
    }
    return outcome;
  }
}

/** Why a job fails when reading its video (or the video's audio) threw `error`. */
function videoFailure(jobId: string, error: unknown): ImportJobError {
  if (error instanceof VideoTooLongError) return "video_too_long";
  if (!(error instanceof VideoFetchError)) {
    console.error(`Import job ${jobId}: reading the video failed`, error);
    Sentry.captureException(error);
  }
  return "video_unavailable";
}

/** Why a job fails when the AI gateway threw `error`. */
function aiFailure(jobId: string, error: unknown): ImportJobError {
  if (error instanceof AiBudgetError) return "ai_unavailable";
  if (error instanceof AiQuotaError) return "quota_exceeded";
  // A failed model call, or anything else: the job must not stay `processing`.
  if (!(error instanceof AiFailedError)) console.error(`Import job ${jobId} failed`, error);
  Sentry.captureException(error);
  return "failed";
}

/**
 * Marks a `processing` job failed; a failed import does not use up a Trial Import. Null when
 * the job was no longer processing.
 */
async function fail(db: Db, jobId: string, error: ImportJobError): Promise<RunOutcome> {
  const failed = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(importJobs)
      .set({ status: "failed", error, input: null, finishedAt: new Date() })
      .where(and(eq(importJobs.id, jobId), eq(importJobs.status, "processing")))
      .returning({
        userId: importJobs.userId,
        trial: importJobs.trial,
        kind: importJobs.kind,
        sourceUrl: importJobs.sourceUrl,
      });
    if (row?.trial) await giveBackTrialImport(tx, row.userId);
    return row;
  });
  if (!failed) return null;
  await analytics.track(failed.userId, "import_finished", {
    source: importSourceOf(failed),
    outcome: error,
  });
  return { status: "failed" };
}

/** Where a job's text came from, for import success rate per source: `text` or the platform. */
function importSourceOf(job: { kind: ImportJobKind; sourceUrl: string | null }): ImportSource {
  if (job.kind === "text") return "text";
  return (job.sourceUrl && videoPlatformOf(job.sourceUrl)) || "video";
}

/** What the model reads: pasted text, a video's text, or a video's audio. */
type ReadFrom = "text" | "video" | "audio";

const TASK_LINES: Record<ReadFrom, string> = {
  text: "You turn text a user pasted (a recipe post, a chat answer, notes) into a structured cooking recipe.",
  video:
    "You turn a cooking video's title, description and subtitles into a structured cooking recipe. Subtitles are speech, often automatic and without punctuation: gather the ingredients, amounts and steps from everything said and written.",
  audio:
    "You turn a cooking video's title and the speech in its audio into a structured cooking recipe. Listen to the whole audio and gather the ingredients, amounts and steps from everything said; ignore music and other sounds.",
};

function systemPrompt(language: Language, read: ReadFrom): string {
  const name = LANGUAGE_NAMES[language];
  return [
    TASK_LINES[read],
    `Write every text field in ${name}, translating from the source language where needed. Keep each ingredient's "line" exactly as the text wrote it.`,
    'If the text contains no recipe, answer {"recipe": null}. Never invent a recipe the text does not contain; leave a field null when the text does not say.',
    "Use metric units only: g, kg, ml, l, tsp, tbsp, or pcs for countable items. Convert cups, ounces, pounds and other units to metric. Leave amount and unit null for amounts like 'to taste'.",
    'An ingredient\'s "name" is the plain food to look up in a food database, e.g. "yellow onion"; preparation such as "finely chopped" goes into "note".',
    "Group ingredients only when the text does; otherwise use one group with name null.",
    'Each step is one cooking action. Set "timerSeconds" when the step states a duration to wait, and "ingredientNumbers" to the 1-based positions, counted across all groups, of the ingredients the step uses.',
    "Times are whole minutes; servings is the number of portions.",
  ].join("\n");
}

/**
 * The model's Recipe as an Import Draft, its Ingredients matched to Products in `language`.
 * The video's link and channel, when there are, are its Source; else the author the text names.
 */
async function draftFrom(
  db: Db,
  recipe: NonNullable<AiImportAnswer["recipe"]>,
  language: Language,
  source: ImportDraftContent["source"],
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
    source: { url: source.url, author: source.author ?? recipe.author },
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
