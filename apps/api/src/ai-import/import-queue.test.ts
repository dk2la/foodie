import { describe, expect, it } from "vitest";
import { cloudTasksQueue, readCloudTasksConfig } from "./import-queue.js";

const CONFIG = {
  queue: "projects/foodie-test/locations/us-central1/queues/import-jobs",
  workerUrl: "https://foodie-worker-123.us-central1.run.app",
  serviceAccount: "import-tasks@foodie-test.iam.gserviceaccount.com",
};

/** A fake of the metadata server and the Cloud Tasks API that records every request. */
function fakeGoogle({ tasksStatus = 200 } = {}) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.startsWith("http://metadata.google.internal/")) {
      return Response.json({ access_token: "token-1", expires_in: 3599, token_type: "Bearer" });
    }
    return new Response(tasksStatus === 200 ? "{}" : "denied", { status: tasksStatus });
  };
  return { fetchFn, requests };
}

describe("cloudTasksQueue", () => {
  it("creates a task that POSTs the job to the worker with an OIDC token", async () => {
    const google = fakeGoogle();
    const queue = cloudTasksQueue(
      CONFIG,
      google.fetchFn,
    )(async () => {
      throw new Error("Cloud Tasks jobs never run in the API");
    });

    await queue.enqueue("job-1");
    await queue.enqueue("job-2");

    const [metadata, first, second] = google.requests;
    expect(metadata?.init?.headers).toEqual({ "Metadata-Flavor": "Google" });
    // The access token is reused until it nearly expires.
    expect(google.requests).toHaveLength(3);
    expect(first?.url).toBe(
      "https://cloudtasks.googleapis.com/v2/projects/foodie-test/locations/us-central1/queues/import-jobs/tasks",
    );
    expect(first?.init?.method).toBe("POST");
    expect(first?.init?.headers).toMatchObject({ Authorization: "Bearer token-1" });
    expect(JSON.parse(String(first?.init?.body))).toEqual({
      task: {
        dispatchDeadline: "300s",
        httpRequest: {
          httpMethod: "POST",
          url: "https://foodie-worker-123.us-central1.run.app/jobs/job-1",
          oidcToken: {
            serviceAccountEmail: "import-tasks@foodie-test.iam.gserviceaccount.com",
            audience: "https://foodie-worker-123.us-central1.run.app",
          },
        },
      },
    });
    expect(JSON.parse(String(second?.init?.body)).task.httpRequest.url).toMatch(/\/jobs\/job-2$/);
  });

  it("throws when Cloud Tasks refuses the task", async () => {
    const google = fakeGoogle({ tasksStatus: 403 });
    const queue = cloudTasksQueue(CONFIG, google.fetchFn)(async () => {});
    await expect(queue.enqueue("job-1")).rejects.toThrow(/403: denied/);
  });
});

describe("readCloudTasksConfig", () => {
  it("needs all three variables and drops a trailing slash", () => {
    const env = {
      IMPORT_TASKS_QUEUE: CONFIG.queue,
      IMPORT_WORKER_URL: `${CONFIG.workerUrl}/`,
      IMPORT_TASKS_SERVICE_ACCOUNT: CONFIG.serviceAccount,
    };
    expect(readCloudTasksConfig(env)).toEqual(CONFIG);
    expect(readCloudTasksConfig({ ...env, IMPORT_WORKER_URL: "" })).toBeNull();
    expect(readCloudTasksConfig({})).toBeNull();
  });
});
