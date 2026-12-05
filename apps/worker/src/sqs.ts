import { captureError, type ImportJobRunner } from "@foodie/api/worker";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a queued value is an import job id (a UUID) worth running. */
export const isJobId = (value: string) => UUID.test(value);

/** The parts of a Lambda SQS event the worker reads. */
export type SqsEvent = { Records: { messageId: string; body: string }[] };

/** Lambda's partial batch response: the messages to retry. */
export type SqsBatchResponse = { batchItemFailures: { itemIdentifier: string }[] };

/**
 * The import worker's SQS face (ADR 0067): each message's body is an import job id; any other
 * body is dropped. A run that throws is logged, sent to Sentry and reported back, so SQS retries
 * only that message. A failed import is not an error: the runner marks the job failed and the
 * message succeeds.
 */
export function createSqsHandler({ run }: { run: ImportJobRunner }) {
  return async (event: SqsEvent): Promise<SqsBatchResponse> => {
    const batchItemFailures: SqsBatchResponse["batchItemFailures"] = [];
    for (const { messageId, body } of event.Records) {
      // Not a job id: retrying would not help.
      if (!isJobId(body)) continue;
      try {
        await run(body);
      } catch (error) {
        console.error(`Import job ${body} crashed`, error);
        await captureError(error);
        batchItemFailures.push({ itemIdentifier: messageId });
      }
    }
    return { batchItemFailures };
  };
}
