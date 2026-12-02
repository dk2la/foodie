import {
  createAiGateway,
  importJobRunner,
  initSentry,
  pushNotifier,
  readAiConfig,
  readPushSender,
} from "@foodie/api/worker";
import { createDb } from "@foodie/db";
import { serve } from "@hono/node-server";
import { createWorkerApp } from "./app.js";
import { audioFetcher } from "./audio.js";
import { ytDlpFetcher } from "./yt-dlp.js";

// The import worker on Cloud Run (ADR 0052): runs the import jobs Cloud Tasks delivers, for
// text and video AI Imports alike, with yt-dlp reading video links and ffmpeg their audio.

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const databaseUrl = process.env.DATABASE_URL;
const db = databaseUrl ? createDb(databaseUrl) : null;
if (!db) console.warn("DATABASE_URL is not set: every job delivery will fail and be retried");

const ai = readAiConfig(process.env);
if (db && !ai) console.warn("OPENROUTER_API_KEY is not set: every import job will fail");

const run = db
  ? importJobRunner(db, {
      ai: ai ? createAiGateway(db, ai) : null,
      fetchVideo: ytDlpFetcher(),
      fetchAudio: audioFetcher(),
      // "Recipe imported" / "Import didn't work" to the User's devices (ADR 0057).
      notify: pushNotifier(db, readPushSender(process.env)),
    })
  : async () => {
      throw new Error("DATABASE_URL is not set");
    };

serve({ fetch: createWorkerApp({ run }).fetch, port }, (info) => {
  console.log(`Import worker listening on :${info.port}`);
});
