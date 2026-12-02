import { type ImportJobRunner, reportError } from "@foodie/api/worker";
import { Hono } from "hono";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The import worker's HTTP face (ADR 0046). Cloud Tasks POSTs `/jobs/<id>` with an OIDC token
 * that Cloud Run checks before the request gets here (the service is not public). The job runs
 * within the request, so Cloud Run gives it CPU; a thrown error answers 500 and Cloud Tasks
 * retries. A failed import is not an error: the runner marks the job failed and answers 204.
 */
export function createWorkerApp({ run }: { run: ImportJobRunner }) {
  return new Hono()
    .get("/health", (c) =>
      c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
    )
    .post("/jobs/:id", async (c) => {
      const id = c.req.param("id");
      // Not a job id: retrying would not help.
      if (!UUID.test(id)) return c.body(null, 204);
      await run(id);
      return c.body(null, 204);
    })
    .onError(async (error, c) => {
      console.error(`Import job ${c.req.param("id") ?? "?"} crashed`, error);
      return reportError(error, c);
    });
}
