import { streamHandle } from "hono/aws-lambda";
import { createApp } from "./app.js";
import { initSentry } from "./observability.js";
import { wireAppDeps } from "./wiring.js";

// The API on Lambda (ADR 0067): the app is built once per instance and answers through a
// Function URL in RESPONSE_STREAM mode, so Nutritionist replies stream (ADR 0043). An instance
// serves one request at a time, so it keeps one database connection, through Neon's pooler.

initSentry(process.env);

export const handler: ReturnType<typeof streamHandle> = streamHandle(
  createApp(wireAppDeps(process.env, { dbMax: 1 })),
);
