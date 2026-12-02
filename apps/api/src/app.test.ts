import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestApi } from "./test/harness.js";

const { app } = createTestApi();

describe("GET /health", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok" });
  });

  it("reports the git commit the API was built from", async () => {
    vi.stubEnv("GIT_COMMIT", "abc1234");
    const res = await app.request("/health");
    expect(await res.json()).toEqual({ status: "ok", commit: "abc1234" });
  });

  it("reports an unknown commit when none is set", async () => {
    vi.stubEnv("GIT_COMMIT", undefined);
    const res = await app.request("/health");
    expect(await res.json()).toEqual({ status: "ok", commit: "unknown" });
  });
});
