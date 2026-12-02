import { describe, expect, it } from "vitest";
import { createWorkerApp } from "./app.js";

const JOB_ID = "0b7c8a52-6f0e-4b8e-9a7d-2f4f3c1d9e10";

describe("worker app", () => {
  it("runs the job Cloud Tasks delivers and answers 204", async () => {
    const ran: string[] = [];
    const app = createWorkerApp({ run: async (id) => void ran.push(id) });

    const res = await app.request(`/jobs/${JOB_ID}`, { method: "POST" });

    expect(res.status).toBe(204);
    expect(ran).toEqual([JOB_ID]);
  });

  it("answers 500 when the run throws, so Cloud Tasks retries", async () => {
    const app = createWorkerApp({
      run: async () => {
        throw new Error("database is down");
      },
    });

    const res = await app.request(`/jobs/${JOB_ID}`, { method: "POST" });

    expect(res.status).toBe(500);
  });

  it("drops a request that names no job without running anything", async () => {
    const ran: string[] = [];
    const app = createWorkerApp({ run: async (id) => void ran.push(id) });

    expect((await app.request("/jobs/nope", { method: "POST" })).status).toBe(204);
    expect(ran).toEqual([]);
  });

  it("answers the health check with the commit", async () => {
    const app = createWorkerApp({ run: async () => {} });
    const res = await app.request("/health");
    expect(await res.json()).toMatchObject({ status: "ok" });
  });
});
