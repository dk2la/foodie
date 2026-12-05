import {
  createAiGateway,
  type ImportJobRunner,
  importJobRunner,
  pushNotifier,
  readAiConfig,
  readPushSender,
} from "@foodie/api/worker";
import { createDb } from "@foodie/db";
import { audioFetcher } from "./audio.js";
import { ytDlpFetcher } from "./yt-dlp.js";

type Env = Record<string, string | undefined>;

/**
 * The import job runner from the environment, for text and video AI Imports alike, with yt-dlp
 * reading video links and ffmpeg their audio. `poolSize` caps the database connections. Without
 * `DATABASE_URL` every run throws, so the job is retried once the setting is fixed.
 */
export function createImportJobRunner(
  env: Env,
  { poolSize }: { poolSize?: number } = {},
): ImportJobRunner {
  const databaseUrl = env.DATABASE_URL;
  const db = databaseUrl ? createDb(databaseUrl, { max: poolSize }) : null;
  if (!db) console.warn("DATABASE_URL is not set: every job delivery will fail and be retried");

  const ai = readAiConfig(env);
  if (db && !ai) console.warn("OPENROUTER_API_KEY is not set: every import job will fail");

  if (!db) {
    return async () => {
      throw new Error("DATABASE_URL is not set");
    };
  }
  return importJobRunner(db, {
    ai: ai ? createAiGateway(db, ai) : null,
    fetchVideo: ytDlpFetcher(),
    fetchAudio: audioFetcher(),
    // "Recipe imported" / "Import didn't work" to the User's devices (ADR 0057).
    notify: pushNotifier(db, readPushSender(env)),
  });
}
