import { createDb } from "@foodie/db";
import { testClient } from "hono/testing";
import { afterAll, inject } from "vitest";
import { createApp } from "../app.js";
import { createAuth } from "../auth.js";

/**
 * The API in-process over the test Postgres, with its typed client.
 * Call once per test file at module level.
 */
export function createTestApi() {
  const db = createDb(inject("databaseUrl"));
  afterAll(() => db.close());

  const auth = createAuth({
    db,
    secret: "test-secret-not-used-anywhere-else-0123456789",
    baseURL: "http://localhost",
  });
  const app = createApp({ db, auth });

  /** Signs in as a new Guest, as the app does on first launch; returns the session token. */
  async function signInAsGuest(): Promise<string> {
    const res = await app.request("/api/auth/sign-in/anonymous", { method: "POST" });
    if (res.status !== 200)
      throw new Error(`Guest sign-in failed: ${res.status} ${await res.text()}`);
    const token = res.headers.get("set-auth-token");
    if (!token) throw new Error("Guest sign-in returned no set-auth-token header");
    return token;
  }

  /** Typed client that sends the given session token, as the mobile app does. */
  function clientFor(token: string) {
    return testClient(app, undefined, undefined, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  return { app, db, client: testClient(app), clientFor, signInAsGuest };
}
