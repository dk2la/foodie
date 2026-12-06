import { afterEach, describe, expect, it, vi } from "vitest";
import { createSqsHandler, type SqsEvent } from "./sqs.js";

// Sentry is the outside boundary here: record what would be sent instead of sending it.
const captureError = vi.hoisted(() => vi.fn(async (_error: unknown) => {}));
vi.mock("@foodie/api/worker", () => ({ captureError }));

const JOB_ID = "0b7c8a52-6f0e-4b8e-9a7d-2f4f3c1d9e10";

function sqsEvent(...records: { messageId: string; body: string }[]): SqsEvent {
  return { Records: records };
}

describe("worker SQS handler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    captureError.mockClear();
  });

  it("runs the job a message names and reports no failure", async () => {
    const ran: string[] = [];
    const handle = createSqsHandler({ run: async (id) => void ran.push(id) });

    const result = await handle(sqsEvent({ messageId: "m1", body: JOB_ID }));

    expect(result).toEqual({ batchItemFailures: [] });
    expect(ran).toEqual([JOB_ID]);
  });

  it("reports the message whose run throws, so SQS retries only that one, and logs it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = createSqsHandler({
      run: async () => {
        throw new Error("database is down");
      },
    });

    const result = await handle(sqsEvent({ messageId: "m1", body: JOB_ID }));

    expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m1" }] });
    expect(logged).toHaveBeenCalledWith(`Import job ${JOB_ID} crashed`, expect.any(Error));
    expect(captureError).toHaveBeenCalledWith(new Error("database is down"));
  });

  it("runs a job again on the next delivery after its run crashed (ADR 0067 §3)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let runs = 0;
    const handle = createSqsHandler({
      run: async () => {
        runs += 1;
        if (runs === 1) throw new Error("the model hiccuped");
      },
    });

    const first = await handle(sqsEvent({ messageId: "m1", body: JOB_ID }));
    const again = await handle(sqsEvent({ messageId: "m1", body: JOB_ID }));

    expect(first).toEqual({ batchItemFailures: [{ itemIdentifier: "m1" }] });
    expect(again).toEqual({ batchItemFailures: [] });
    expect(runs).toBe(2);
  });

  it("drops a message that names no job without running or reporting anything", async () => {
    const ran: string[] = [];
    const handle = createSqsHandler({ run: async (id) => void ran.push(id) });

    const result = await handle(sqsEvent({ messageId: "m1", body: "nope" }));

    expect(result).toEqual({ batchItemFailures: [] });
    expect(ran).toEqual([]);
    expect(captureError).not.toHaveBeenCalled();
  });

  it("handles several messages independently, reporting only the one that threw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const OTHER_JOB_ID = "6d1f2e3a-4b5c-4d6e-8f70-819a2b3c4d5e";
    const ran: string[] = [];
    const handle = createSqsHandler({
      run: async (id) => {
        ran.push(id);
        if (id === JOB_ID) throw new Error("database is down");
      },
    });

    const result = await handle(
      sqsEvent(
        { messageId: "m1", body: JOB_ID },
        { messageId: "m2", body: "nope" },
        { messageId: "m3", body: OTHER_JOB_ID },
      ),
    );

    expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m1" }] });
    expect(ran).toEqual([JOB_ID, OTHER_JOB_ID]);
  });
});
