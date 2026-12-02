import * as Sentry from "@sentry/node";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { initSentry, reportError, scrubEvent } from "./observability.js";

describe("initSentry", () => {
  it("stays off without a DSN", () => {
    expect(initSentry({ NODE_ENV: "production" })).toBe(false);
  });

  it("stays off outside production", () => {
    expect(initSentry({ SENTRY_DSN: "https://key@example.invalid/1", NODE_ENV: "test" })).toBe(
      false,
    );
  });
});

describe("scrubEvent", () => {
  it("drops request bodies, headers, cookies and query strings", () => {
    const event = scrubEvent({
      request: {
        url: "https://api.example.com/recipes",
        method: "POST",
        data: { weight: 80 },
        headers: { authorization: "Bearer secret" },
        cookies: { session: "secret" },
        query_string: "q=secret",
      },
    });
    expect(event.request).toEqual({ url: "https://api.example.com/recipes", method: "POST" });
  });

  it("keeps only the User id", () => {
    const event = scrubEvent({ user: { id: "user-1", email: "a@b.c", ip_address: "1.2.3.4" } });
    expect(event.user).toEqual({ id: "user-1" });
  });
});

describe("reportError", () => {
  afterEach(async () => {
    await Sentry.close();
  });

  it("reports the error to Sentry and answers 500 without details", async () => {
    const reported: Sentry.ErrorEvent[] = [];
    Sentry.init({
      dsn: "https://key@example.invalid/1",
      defaultIntegrations: false,
      beforeSend: (event) => {
        reported.push(event);
        return null;
      },
    });
    const app = new Hono()
      .get("/boom", () => {
        throw new Error("boom");
      })
      .onError(reportError);

    const res = await app.request("/boom");

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal_error" });
    expect(reported.map((e) => e.exception?.values?.[0]?.value)).toEqual(["boom"]);
  });
});
