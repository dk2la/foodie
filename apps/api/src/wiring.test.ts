import { afterEach, describe, expect, it, vi } from "vitest";
import { type ImportQueueFactory, inProcessQueue } from "./ai-import/import-queue.js";
import { createApp } from "./app.js";
import { chooseImportQueue, wireAppDeps } from "./wiring.js";

const CLOUD_TASKS = {
  IMPORT_TASKS_QUEUE: "projects/foodie-test/locations/us-central1/queues/import-jobs",
  IMPORT_WORKER_URL: "https://foodie-worker-123.us-central1.run.app",
  IMPORT_TASKS_SERVICE_ACCOUNT: "import-tasks@foodie-test.iam.gserviceaccount.com",
};

const SQS = {
  IMPORT_QUEUE_URL: "https://sqs.eu-north-1.amazonaws.com/123456789012/import-jobs",
  AWS_REGION: "eu-north-1",
  AWS_ACCESS_KEY_ID: "AKIATEST",
  AWS_SECRET_ACCESS_KEY: "secret",
};

describe("chooseImportQueue", () => {
  it("sends jobs through SQS when it is configured, in production too", () => {
    const queue = chooseImportQueue({ ...SQS, NODE_ENV: "production" });
    expect(queue).not.toBeNull();
    expect(queue).not.toBe(inProcessQueue);
  });

  it("sends jobs through Cloud Tasks when it is configured, in production too", () => {
    const queue = chooseImportQueue({ ...CLOUD_TASKS, NODE_ENV: "production" });
    expect(queue).not.toBeNull();
    expect(queue).not.toBe(inProcessQueue);
  });

  it("runs jobs in this process outside production when no queue is configured", () => {
    expect(chooseImportQueue({})).toBe(inProcessQueue);
    expect(chooseImportQueue({ NODE_ENV: "development" })).toBe(inProcessQueue);
  });

  it("has no queue in production when none is configured", () => {
    expect(chooseImportQueue({ NODE_ENV: "production" })).toBeNull();
  });

  it("takes the first configured remote queue", () => {
    const other: ImportQueueFactory = () => ({ enqueue: async () => {} });
    const queue = chooseImportQueue({ NODE_ENV: "production" }, [() => null, () => other]);
    expect(queue).toBe(other);
  });
});

describe("wireAppDeps", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts without a database and says so", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = wireAppDeps({ NODE_ENV: "production" });
    expect(deps.db).toBeNull();
    expect(deps.auth).toBeNull();
    expect(deps.importQueue).toBeNull();
    expect(warn).toHaveBeenCalledWith("DATABASE_URL is not set: database routes will answer 503");
  });

  it("refuses a database without BETTER_AUTH_SECRET", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => wireAppDeps({ DATABASE_URL: "postgres://localhost:1/none" })).toThrow(
      "BETTER_AUTH_SECRET must be set together with DATABASE_URL",
    );
  });

  it("guards the app with ORIGIN_SECRET when it is set", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = createApp(wireAppDeps({ ORIGIN_SECRET: "cloudfront-only" }));
    expect((await app.request("/health")).status).toBe(403);
    const res = await app.request("/health", { headers: { "x-origin-secret": "cloudfront-only" } });
    expect(res.status).toBe(200);
  });

  it("leaves the app open without ORIGIN_SECRET", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = createApp(wireAppDeps({}));
    expect((await app.request("/health")).status).toBe(200);
  });
});
