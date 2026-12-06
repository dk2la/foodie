// How long an AI Import job may take (ADR 0067 §3). The infra sets the worker timeout, the SQS
// visibility timeout and the dead-letter redrive from these; the API decides from them when a
// job still `processing` is lost. One source, so the two cannot drift apart.

/** Deliveries SQS gives an import job before it moves to the dead-letter queue. */
export const IMPORT_JOB_ATTEMPTS = 3;

/** The import worker's timeout: the longest one run of a job can take. */
export const IMPORT_RUN_TIMEOUT_SECONDS = 5 * 60;

/** How long SQS hides a delivered job: above the worker timeout, so runs never overlap. */
export const IMPORT_VISIBILITY_TIMEOUT_SECONDS = IMPORT_RUN_TIMEOUT_SECONDS + 60;

/** Room for a job waiting in the queue behind others (the worker runs at most 2 at once). */
export const IMPORT_BACKLOG_MARGIN_SECONDS = 30 * 60;

/**
 * The whole retry window: every delivery used up, plus the backlog margin. A job created
 * longer ago than this and still `processing` is lost.
 */
export const IMPORT_RETRY_WINDOW_SECONDS =
  IMPORT_JOB_ATTEMPTS * IMPORT_VISIBILITY_TIMEOUT_SECONDS + IMPORT_BACKLOG_MARGIN_SECONDS;
