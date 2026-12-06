import { IMPORT_JOB_ATTEMPTS } from "@foodie/shared";
import * as Sentry from "@sentry/node";

// The queue that starts import jobs (ADR 0010, ADR 0067). Routes only enqueue a job id; how and
// where the job then runs is the queue's business: in production SQS delivers it to the worker
// Lambda (apps/worker, see sqs-queue.ts), in dev and tests it runs in this process. Another
// queue (pg-boss on a self-hosted server, say) can replace SQS without changing the import logic.

/**
 * Runs one import job to its end; a failed import marks the job failed instead of throwing. It
 * throws to have the job delivered again: the database failed, or the model did with attempts
 * left (ADR 0067 §3).
 */
export type ImportJobRunner = (jobId: string) => Promise<void>;

export type ImportQueue = {
  /** Hands the job over to be run soon; resolves once it is queued, not once it has run. */
  enqueue(jobId: string): Promise<void>;
};

/** Builds a queue that runs jobs with `run` (a queue that runs them elsewhere ignores it). */
export type ImportQueueFactory = (run: ImportJobRunner) => ImportQueue;

/**
 * Dev only: runs each job in this process right after the response. Not for Lambda, which
 * freezes the instance once the response is sent, so a job left running would stall.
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
 * see a job `processing` first. Like SQS, a run that throws is delivered again, up to
 * `IMPORT_JOB_ATTEMPTS` deliveries; then the job is dropped (SQS's dead-letter queue).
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
      const deliveries = new Map<string, number>();
      while (pending.length > 0) {
        const jobId = pending.shift();
        if (!jobId) continue;
        const delivery = (deliveries.get(jobId) ?? 0) + 1;
        deliveries.set(jobId, delivery);
        try {
          await runner(jobId);
        } catch {
          if (delivery < IMPORT_JOB_ATTEMPTS) pending.push(jobId);
        }
      }
    },
  };
}
