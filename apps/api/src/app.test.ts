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

describe("origin secret", () => {
  const guarded = createApp({ db: null, auth: null, originSecret: "cloudfront-only" });

  it("answers 403 to a request without the origin header", async () => {
    const res = await guarded.request("/health");
    expect(res.status).toBe(403);
  });

  it("answers 403 to a request with a wrong origin header", async () => {
    const res = await guarded.request("/health", { headers: { "x-origin-secret": "guess" } });
    expect(res.status).toBe(403);
  });

  it("answers 403 on every route, not only /health", async () => {
    const res = await guarded.request("/api/auth/sign-in/anonymous", { method: "POST" });
    expect(res.status).toBe(403);
  });

  it("answers normally with the right origin header", async () => {
    const res = await guarded.request("/health", {
      headers: { "x-origin-secret": "cloudfront-only" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok" });
  });

  it("leaves requests untouched when no origin secret is configured", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
  });
});
