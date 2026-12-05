import { initSentry } from "@foodie/api/worker";
import { serve } from "@hono/node-server";
import { createWorkerApp } from "./app.js";
import { createImportJobRunner } from "./runner.js";

// The import worker on Cloud Run (ADR 0052): runs the import jobs Cloud Tasks delivers.

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const run = createImportJobRunner(process.env);

serve({ fetch: createWorkerApp({ run }).fetch, port }, (info) => {
  console.log(`Import worker listening on :${info.port}`);
});
