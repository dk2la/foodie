import * as Sentry from "@sentry/node";

// The queue that starts import jobs (ADR 0010, ADR 0052). Routes only enqueue a job id; how and
// where the job then runs is the queue's business: in production Cloud Tasks delivers it to the
// worker (apps/worker), in dev and tests it runs in this process. pg-boss can replace Cloud
// Tasks on a self-hosted server without changing the import logic.

/** Runs one import job to its end; never throws for a failed import (it marks the job failed). */
export type ImportJobRunner = (jobId: string) => Promise<void>;

export type ImportQueue = {
  /** Hands the job over to be run soon; resolves once it is queued, not once it has run. */
  enqueue(jobId: string): Promise<void>;
};

/** Builds a queue that runs jobs with `run` (a queue that runs them elsewhere ignores it). */
export type ImportQueueFactory = (run: ImportJobRunner) => ImportQueue;

/**
 * Dev only: runs each job in this process right after the response. Not for Cloud Run, which
 * throttles CPU once the response is sent (ADR 0001 keeps the API on request-based billing).
 */
export const inProcessQueue: ImportQueueFactory = (run) => ({
  async enqueue(jobId) {
    setImmediate(() => {
      run(jobId).catch((error: unknown) => {
        console.error(`Import job ${jobId} crashed`, error);
        Sentry.captureException(error);
      });
    });
  },
});

/**
 * The test queue: keeps enqueued job ids until the test runs them with `runAll`, so a test can
 * see a job `processing` first.
 */
export function createMemoryQueue() {
  const pending: string[] = [];
  let runner: ImportJobRunner | null = null;
  const factory: ImportQueueFactory = (run) => {
    runner = run;
    return {
      async enqueue(jobId) {
        pending.push(jobId);
      },
    };
  };
  return {
    factory,
    pending,
    /** Runs every queued job, in order, until none is left. */
    async runAll() {
      if (!runner) throw new Error("The memory queue is not connected to an app");
      while (pending.length > 0) {
        const jobId = pending.shift();
        if (jobId) await runner(jobId);
      }
    },
  };
}

export type CloudTasksConfig = {
  /** `projects/<project>/locations/<region>/queues/<queue>`. */
  queue: string;
  /** The worker's Cloud Run URL; also the audience of the OIDC token Cloud Run checks. */
  workerUrl: string;
  /** The service account Cloud Tasks signs the OIDC token as; it may invoke the worker. */
  serviceAccount: string;
};

/** Cloud Tasks from `IMPORT_TASKS_QUEUE`, `IMPORT_WORKER_URL` and `IMPORT_TASKS_SERVICE_ACCOUNT`, or null unless all three are set. */
export function readCloudTasksConfig(
  env: Record<string, string | undefined>,
): CloudTasksConfig | null {
  const queue = env.IMPORT_TASKS_QUEUE;
  const workerUrl = env.IMPORT_WORKER_URL?.replace(/\/+$/, "");
  const serviceAccount = env.IMPORT_TASKS_SERVICE_ACCOUNT;
  if (!queue || !workerUrl || !serviceAccount) return null;
  return { queue, workerUrl, serviceAccount };
}

/** How long the worker may take on one job before Cloud Tasks retries it. */
export const WORKER_DISPATCH_DEADLINE = "300s";

const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

/**
 * Production: each job becomes a Cloud Task that POSTs `/jobs/<id>` to the worker with an OIDC
 * token, so only Cloud Tasks can invoke the private worker. The API calls the Cloud Tasks REST
 * API as its Cloud Run service account, with a token from the metadata server (no key).
 */
export function cloudTasksQueue(
  config: CloudTasksConfig,
  fetchFn: typeof fetch = fetch,
): ImportQueueFactory {
  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt > Date.now()) return token.value;
    const res = await fetchFn(METADATA_TOKEN_URL, { headers: { "Metadata-Flavor": "Google" } });
    if (!res.ok) throw new Error(`The metadata server answered ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    // Renew a minute early, so a token never expires on its way.
    token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in - 60) * 1000 };
    return token.value;
  }

  return () => ({
    async enqueue(jobId) {
      const res = await fetchFn(`https://cloudtasks.googleapis.com/v2/${config.queue}/tasks`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await accessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          task: {
            dispatchDeadline: WORKER_DISPATCH_DEADLINE,
            httpRequest: {
              httpMethod: "POST",
              url: `${config.workerUrl}/jobs/${jobId}`,
              oidcToken: {
                serviceAccountEmail: config.serviceAccount,
                audience: config.workerUrl,
              },
            },
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Cloud Tasks answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
      }
    },
  });
}
