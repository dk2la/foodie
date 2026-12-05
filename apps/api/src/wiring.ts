import { createDb } from "@foodie/db";
import { readAiConfig } from "./ai.js";
import {
  cloudTasksQueue,
  type ImportQueueFactory,
  inProcessQueue,
  readCloudTasksConfig,
} from "./ai-import/import-queue.js";
import { readSqsConfig, sqsQueue } from "./ai-import/sqs-queue.js";
import type { AppDeps } from "./app.js";
import { type Auth, createAuth } from "./auth.js";
import { emailCodeSender } from "./email.js";
import { readPhotoStore } from "./photos.js";
import { readProConfig } from "./pro.js";
import { readPushSender } from "./push.js";

// Builds the API's dependencies from env, the one place every entry (the Node server, later the
// Lambda) wires them, so the entries cannot drift. Unset optional integrations stay off with a
// warning; DATABASE_URL without BETTER_AUTH_SECRET is a startup error.

type Env = Record<string, string | undefined>;

/** A queue that runs import jobs outside this process, read from env; null when unconfigured. */
export type RemoteImportQueue = (env: Env) => ImportQueueFactory | null;

/** Cloud Tasks to the worker (ADR 0052), when `IMPORT_TASKS_*` is set. */
export const cloudTasksFromEnv: RemoteImportQueue = (env) => {
  const config = readCloudTasksConfig(env);
  return config ? cloudTasksQueue(config) : null;
};

/** SQS to the worker Lambda (ADR 0067), when `IMPORT_QUEUE_URL` and the AWS credentials are set. */
export const sqsFromEnv: RemoteImportQueue = (env) => {
  const config = readSqsConfig(env);
  return config ? sqsQueue(config) : null;
};

/** The remote queues in order of preference; the first one configured wins. */
export const REMOTE_IMPORT_QUEUES: readonly RemoteImportQueue[] = [sqsFromEnv, cloudTasksFromEnv];

/**
 * The queue AI Import jobs start through: the first configured remote queue; otherwise, only
 * outside production, this process (Cloud Run throttles CPU after the response); else none, and
 * starting an AI Import answers 503.
 */
export function chooseImportQueue(
  env: Env,
  remoteQueues: readonly RemoteImportQueue[] = REMOTE_IMPORT_QUEUES,
): ImportQueueFactory | null {
  for (const remote of remoteQueues) {
    const queue = remote(env);
    if (queue) return queue;
  }
  return env.NODE_ENV !== "production" ? inProcessQueue : null;
}

export type WiringOptions = {
  /** Postgres pool size; a Lambda instance serves one request at a time and passes 1. */
  dbMax?: number;
  /** The remote import queues to try, in order; by default {@link REMOTE_IMPORT_QUEUES}. */
  remoteImportQueues?: readonly RemoteImportQueue[];
};

/** The dependencies `createApp` needs, built from env. */
export function wireAppDeps(env: Env, options: WiringOptions = {}): AppDeps {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) console.warn("DATABASE_URL is not set: database routes will answer 503");

  const db = databaseUrl ? createDb(databaseUrl, { max: options.dbMax }) : null;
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
    });
  }

  const pro = readProConfig(env);
  if (db && !pro.webhookAuth) {
    console.warn("REVENUECAT_WEBHOOK_AUTH is not set: Pro purchases will not reach the API");
  }

  const ai = readAiConfig(env);
  if (db && !ai) console.warn("OPENROUTER_API_KEY is not set: AI features will answer 503");

  const photos = readPhotoStore(env);
  if (db && !photos) console.warn("R2_* is not set: recipe photo uploads will answer 503");

  const importQueue = chooseImportQueue(env, options.remoteImportQueues);
  if (!importQueue && db && ai)
    console.warn("IMPORT_QUEUE_URL is not set: AI Import will answer 503");

  // Jobs run in this process only in dev; in production the worker sends the pushes (ADR 0057).
  const push = readPushSender(env);

  // Set behind CloudFront, which sends it on every request; unset in local dev (ADR 0067).
  const originSecret = env.ORIGIN_SECRET || null;

  return { db, auth, pro, ai, photos, importQueue, push, originSecret };
}

/** The non-empty values among the given env vars. */
function listEnv(...values: (string | undefined)[]): string[] {
  return values.filter((value): value is string => Boolean(value));
}
