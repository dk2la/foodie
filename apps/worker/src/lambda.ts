import { initSentry } from "@foodie/api/worker";
import { createImportJobRunner } from "./runner.js";
import { createSqsHandler } from "./sqs.js";

// The import worker on Lambda (ADR 0067): runs the import jobs SQS delivers. Each instance
// handles one message at a time, so it keeps one connection, through Neon's pooler.

console.log(`Import worker starting, commit ${process.env.GIT_COMMIT ?? "unknown"}`);
initSentry(process.env);

export const handler = createSqsHandler({
  run: createImportJobRunner(process.env, { poolSize: 1 }),
});
