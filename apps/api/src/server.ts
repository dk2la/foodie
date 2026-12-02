import { createDb } from "@foodie/db";
import { serve } from "@hono/node-server";
import { readAiConfig } from "./ai.js";
import {
  cloudTasksQueue,
  type ImportQueueFactory,
  inProcessQueue,
  readCloudTasksConfig,
} from "./ai-import/import-queue.js";
import { createApp } from "./app.js";
import { type Auth, createAuth } from "./auth.js";
import { emailCodeSender } from "./email.js";
import { initSentry } from "./observability.js";
import { readPhotoStore } from "./photos.js";
import { readProConfig } from "./pro.js";
import { readPushSender } from "./push.js";

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) console.warn("DATABASE_URL is not set: database routes will answer 503");

const db = databaseUrl ? createDb(databaseUrl) : null;
let auth: Auth | null = null;
if (db) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set together with DATABASE_URL");
  auth = createAuth({
    db,
    secret,
    baseURL: process.env.BETTER_AUTH_URL,
    appleClientIds: listEnv(process.env.APPLE_BUNDLE_ID),
    googleClientIds: listEnv(process.env.GOOGLE_WEB_CLIENT_ID, process.env.GOOGLE_IOS_CLIENT_ID),
    sendEmailCode: emailCodeSender(process.env),
  });
}

const pro = readProConfig(process.env);
if (db && !pro.webhookAuth) {
  console.warn("REVENUECAT_WEBHOOK_AUTH is not set: Pro purchases will not reach the API");
}

const ai = readAiConfig(process.env);
if (db && !ai) console.warn("OPENROUTER_API_KEY is not set: AI features will answer 503");

const photos = readPhotoStore(process.env);
if (db && !photos) console.warn("R2_* is not set: recipe photo uploads will answer 503");

// AI Import jobs go through Cloud Tasks to the worker (ADR 0052). Only outside production may
// they run in this process: Cloud Run throttles CPU after the response.
const cloudTasks = readCloudTasksConfig(process.env);
let importQueue: ImportQueueFactory | null = null;
if (cloudTasks) importQueue = cloudTasksQueue(cloudTasks);
else if (process.env.NODE_ENV !== "production") importQueue = inProcessQueue;
else if (db && ai) console.warn("IMPORT_TASKS_* is not set: AI Import will answer 503");

// Jobs run in this process only in dev; in production the worker sends the pushes (ADR 0056).
const push = readPushSender(process.env);

const app = createApp({ db, auth, pro, ai, photos, importQueue, push });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on :${info.port}`);
});

/** The non-empty values among the given env vars. */
function listEnv(...values: (string | undefined)[]): string[] {
  return values.filter((value): value is string => Boolean(value));
}
