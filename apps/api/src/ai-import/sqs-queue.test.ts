import { describe, expect, it } from "vitest";
import { readSqsConfig, sqsQueue } from "./sqs-queue.js";

const CONFIG = {
  queueUrl: "https://sqs.eu-north-1.amazonaws.com/123456789012/import-jobs",
  region: "eu-north-1",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
  sessionToken: "session-token-1",
};

/** A fake of the SQS API that records every request. */
function fakeSqs({ status = 200, body = '{"MessageId":"m-1"}' } = {}) {
  const requests: Request[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return new Response(body, { status });
  };
  return { fetchFn, requests };
}

const neverRun = async () => {
  throw new Error("SQS jobs never run in the API");
};

describe("sqsQueue", () => {
  it("sends one signed SendMessage per job to the configured queue", async () => {
    const sqs = fakeSqs();
    const queue = sqsQueue(CONFIG, sqs.fetchFn)(neverRun);

    await queue.enqueue("job-1");
    await queue.enqueue("job-2");

    expect(sqs.requests).toHaveLength(2);
    const [first, second] = sqs.requests;
    expect(first?.method).toBe("POST");
    expect(first?.url).toBe("https://sqs.eu-north-1.amazonaws.com/");
    expect(first?.headers.get("x-amz-target")).toBe("AmazonSQS.SendMessage");
    expect(first?.headers.get("content-type")).toBe("application/x-amz-json-1.0");
    expect(first?.headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-north-1\/sqs\/aws4_request, /,
    );
    expect(first?.headers.get("x-amz-security-token")).toBe("session-token-1");
    expect(await first?.json()).toEqual({ QueueUrl: CONFIG.queueUrl, MessageBody: "job-1" });
    expect(await second?.json()).toEqual({ QueueUrl: CONFIG.queueUrl, MessageBody: "job-2" });
  });

  it("throws with the status and the answer when SQS refuses the message", async () => {
    const sqs = fakeSqs({ status: 400, body: '{"__type":"QueueDoesNotExist"}' });
    const queue = sqsQueue(CONFIG, sqs.fetchFn)(neverRun);
    await expect(queue.enqueue("job-1")).rejects.toThrow(/400: \{"__type":"QueueDoesNotExist"\}/);
  });

  it("keeps at most 500 characters of the answer in the error", async () => {
    const sqs = fakeSqs({ status: 500, body: "x".repeat(2000) });
    const queue = sqsQueue(CONFIG, sqs.fetchFn)(neverRun);
    const error = await queue.enqueue("job-1").catch((e: unknown) => e);
    expect(String(error)).toContain(`500: ${"x".repeat(500)}`);
    expect(String(error)).not.toContain("x".repeat(501));
  });
});

describe("readSqsConfig", () => {
  const env = {
    IMPORT_QUEUE_URL: CONFIG.queueUrl,
    AWS_REGION: CONFIG.region,
    AWS_ACCESS_KEY_ID: CONFIG.accessKeyId,
    AWS_SECRET_ACCESS_KEY: CONFIG.secretAccessKey,
    AWS_SESSION_TOKEN: CONFIG.sessionToken,
  };

  it("reads the queue, the Region and the credentials", () => {
    expect(readSqsConfig(env)).toEqual(CONFIG);
  });

  it("does not need a session token", () => {
    const { AWS_SESSION_TOKEN: _, ...longLived } = env;
    expect(readSqsConfig(longLived)).toEqual({ ...CONFIG, sessionToken: undefined });
  });

  it("is null unless every other variable is set", () => {
    for (const name of [
      "IMPORT_QUEUE_URL",
      "AWS_REGION",
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
    ] as const) {
      expect(readSqsConfig({ ...env, [name]: "" })).toBeNull();
      expect(readSqsConfig({ ...env, [name]: undefined })).toBeNull();
    }
    expect(readSqsConfig({})).toBeNull();
  });
});
