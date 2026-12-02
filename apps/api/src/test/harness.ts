import { createDb } from "@foodie/db";
import { testClient } from "hono/testing";
import { afterAll, inject } from "vitest";
import { createApp } from "../app.js";
import { createAuth } from "../auth.js";
import type { ProConfig } from "../pro.js";
import type { RevenueCatEvent } from "../revenuecat.js";

/** The Authorization header the test API expects on RevenueCat webhooks. */
export const TEST_WEBHOOK_AUTH = "Bearer test-revenuecat-webhook-secret";

/** The migrated test database URL, or null when DB tests must skip. */
export const testDatabaseUrl = inject("databaseUrl");

/**
 * The API in-process over the test Postgres, with its typed client.
 * Call once per test file at module level, inside `describe.skipIf(!testDatabaseUrl)`.
 */
export function createTestApi() {
  // Skipped suites are still collected; the connection is lazy, so a placeholder URL is never used.
  const db = createDb(testDatabaseUrl ?? "postgres://skipped@localhost/skipped", { max: 2 });
  afterAll(() => db.close());

  const auth = createAuth({
    db,
    secret: "test-secret-not-used-anywhere-else-0123456789",
    baseURL: "http://localhost",
  });
  /** What the fake RevenueCat REST API knows: User id → when `pro` ends (null: never). */
  const revenueCatSubscribers = new Map<string, Date | null>();
  const pro: ProConfig = {
    webhookAuth: TEST_WEBHOOK_AUTH,
    freeFeatures: new Set(),
    subscriberLookup: async (userId) =>
      revenueCatSubscribers.has(userId)
        ? { expiresAt: revenueCatSubscribers.get(userId) ?? null }
        : null,
  };
  const app = createApp({ db, auth, pro });

  /** Signs in as a new Guest, as the app does on first launch; returns the session token. */
  async function signInAsGuest(): Promise<string> {
    const res = await app.request("/api/auth/sign-in/anonymous", { method: "POST" });
    if (res.status !== 200) {
      throw new Error(`Guest sign-in failed: ${res.status} ${await res.text()}`);
    }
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

  /** Delivers a RevenueCat webhook event as RevenueCat does, with the configured Authorization header. */
  function sendRevenueCatEvent(event: RevenueCatEvent, authorization = TEST_WEBHOOK_AUTH) {
    return app.request("/webhooks/revenuecat", {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ api_version: "1.0", event }),
    });
  }

  return {
    app,
    db,
    auth,
    client: testClient(app),
    clientFor,
    signInAsGuest,
    sendRevenueCatEvent,
    revenueCatSubscribers,
  };
}
