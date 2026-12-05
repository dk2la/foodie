import { AwsClient } from "aws4fetch";
import type { ImportQueueFactory } from "./import-queue.js";

// The AWS queue for import jobs (ADR 0067): each job id becomes one SQS message, which SQS
// hands to the worker Lambda. Calls the SQS JSON API signed with aws4fetch, so the API needs
// no AWS SDK.

export type SqsConfig = {
  /** `https://sqs.<region>.amazonaws.com/<account>/<queue>`. */
  queueUrl: string;
  /** The queue's Region; SQS is called at its regional endpoint. */
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Set for temporary credentials, such as a Lambda execution role's. */
  sessionToken: string | undefined;
};

/**
 * SQS from `IMPORT_QUEUE_URL`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`
 * (plus `AWS_SESSION_TOKEN` when the credentials are temporary), or null unless all four are
 * set. On Lambda only `IMPORT_QUEUE_URL` is ours: Lambda sets the rest from the function's
 * execution role.
 */
export function readSqsConfig(env: Record<string, string | undefined>): SqsConfig | null {
  const queueUrl = env.IMPORT_QUEUE_URL;
  const region = env.AWS_REGION;
  const accessKeyId = env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
  if (!queueUrl || !region || !accessKeyId || !secretAccessKey) return null;
  return {
    queueUrl,
    region,
    accessKeyId,
    secretAccessKey,
    sessionToken: env.AWS_SESSION_TOKEN || undefined,
  };
}

/** Production on AWS: each job becomes one SQS message whose body is the job id. */
export function sqsQueue(config: SqsConfig, fetchFn: typeof fetch = fetch): ImportQueueFactory {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    service: "sqs",
    region: config.region,
  });
  const endpoint = `https://sqs.${config.region}.amazonaws.com/`;

  return () => ({
    async enqueue(jobId) {
      // Signed here and sent with fetchFn: AwsClient.fetch would call the global fetch.
      const signed = await client.sign(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-amz-json-1.0",
          "X-Amz-Target": "AmazonSQS.SendMessage",
        },
        body: JSON.stringify({ QueueUrl: config.queueUrl, MessageBody: jobId }),
      });
      const res = await fetchFn(signed);
      if (!res.ok) {
        throw new Error(`SQS answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
      }
    },
  });
}
