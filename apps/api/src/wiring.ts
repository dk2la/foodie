import { createDb } from "@foodie/db";
import { readAiConfig } from "./ai.js";
import { type ImportQueueFactory, inProcessQueue } from "./ai-import/import-queue.js";
import { readSqsConfig, sqsQueue } from "./ai-import/sqs-queue.js";
import type { AppDeps } from "./app.js";
import { type Auth, createAuth } from "./auth.js";
import { emailCodeSender } from "./email.js";
import { readPhotoStore } from "./photos.js";
import { readProConfig } from "./pro.js";
import { readPushSender } from "./push.js";

// Builds the API's dependencies from env, the one place every entry (the Node server, the
// Lambda) wires them, so the entries cannot drift. Unset optional integrations stay off with a
// warning; DATABASE_URL without BETTER_AUTH_SECRET is a startup error.

type Env = Record<string, string | undefined>;

/**
 * The queue AI Import jobs start through: SQS to the worker Lambda (ADR 0067) when
 * `IMPORT_QUEUE_URL` and the AWS credentials are set; otherwise, only outside production, this
 * process (Lambda freezes the instance after the response); else none, and starting an AI Import
 * answers 503.
 */
export function chooseImportQueue(env: Env): ImportQueueFactory | null {
  const sqs = readSqsConfig(env);
  if (sqs) return sqsQueue(sqs);
  return env.NODE_ENV !== "production" ? inProcessQueue : null;
}

export type WiringOptions = {
  /** Postgres pool size; a Lambda instance serves one request at a time and passes 1. */
  dbMax?: number;
};

/** The dependencies `createApp` needs, built from env. */
export function wireAppDeps(env: Env, options: WiringOptions = {}): AppDeps {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) console.warn("DATABASE_URL is not set: database routes will answer 503");

  const db = databaseUrl ? createDb(databaseUrl, { max: options.dbMax }) : null;
  const photos = readPhotoStore(env);
  if (db && !photos) console.warn("R2_* is not set: recipe photo uploads will answer 503");

  const trialImportSecret = env.TRIAL_IMPORT_HMAC_SECRET || null;
  if (db && !trialImportSecret) {
    console.warn("TRIAL_IMPORT_HMAC_SECRET is not set: account deletion resets Trial Imports");
  }

  let auth: Auth | null = null;
  if (db) {
    const secret = env.BETTER_AUTH_SECRET;
    if (!secret) throw new Error("BETTER_AUTH_SECRET must be set together with DATABASE_URL");
    auth = createAuth({
      db,
      secret,
      baseURL: env.BETTER_AUTH_URL,
      appleClientIds: listEnv(env.APPLE_BUNDLE_ID),
      googleClientIds: listEnv(env.GOOGLE_WEB_CLIENT_ID, env.GOOGLE_IOS_CLIENT_ID),
      sendEmailCode: emailCodeSender(env),
      photos,
      trialImportSecret,
    });
  }

  const pro = readProConfig(env);
  if (db && !pro.webhookAuth) {
    console.warn("REVENUECAT_WEBHOOK_AUTH is not set: Pro purchases will not reach the API");
  }

  const ai = readAiConfig(env);
  if (db && !ai) console.warn("OPENROUTER_API_KEY is not set: AI features will answer 503");

  const importQueue = chooseImportQueue(env);
  if (!importQueue && db && ai)
    console.warn("IMPORT_QUEUE_URL is not set: AI Import will answer 503");

  // Jobs run in this process only in dev; in production the worker sends the pushes (ADR 0057).
  const push = readPushSender(env);

  // Set behind CloudFront, which sends it on every request; unset in local dev (ADR 0067).
  const originSecret = env.ORIGIN_SECRET || null;

  return { db, auth, pro, ai, photos, importQueue, push, originSecret, trialImportSecret };
}

/** The non-empty values among the given env vars. */
function listEnv(...values: (string | undefined)[]): string[] {
  return values.filter((value): value is string => Boolean(value));
}
