import * as Sentry from "@sentry/node";

// The queue that starts import jobs (ADR 0010, ADR 0035). Routes only enqueue a job id; how and
// where the job then runs is the queue's business, so Cloud Tasks (or pg-boss) can replace the
// in-process queue without changing the import logic.

/** Runs one import job to its end; never throws for a failed import (it marks the job failed). */
export type ImportJobRunner = (jobId: string) => Promise<void>;

export type ImportQueue = {
  /** Hands the job over to be run soon; resolves once it is queued, not once it has run. */
  enqueue(jobId: string): Promise<void>;
};

/** Builds a queue that runs jobs with `run`. */
export type ImportQueueFactory = (run: ImportJobRunner) => ImportQueue;

/**
 * Runs each job in this process right after the response (Cloud Run keeps CPU between
 * requests, `--no-cpu-throttling`). A job lost with its instance stays `processing` until it
 * counts as timed out (`IMPORT_JOB_TIMEOUT_MS`).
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
