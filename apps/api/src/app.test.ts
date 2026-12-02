import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";

const app = createApp({ db: null, auth: null });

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

describe("without a database", () => {
  it("answers 503 to Guest sign-in and to authenticated routes", async () => {
    const signIn = await app.request("/api/auth/sign-in/anonymous", { method: "POST" });
    expect(signIn.status).toBe(503);
    expect((await app.request("/me")).status).toBe(503);
  });

  it("answers 503 to Product search", async () => {
    const res = await app.request("/products/search?q=onion");
    expect(res.status).toBe(503);
  });
});
