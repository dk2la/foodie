import { createDb, schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { testClient } from "hono/testing";
import { afterAll, inject } from "vitest";
import { createMemoryQueue } from "../ai-import/import-queue.js";
import {
  type VideoAudio,
  VideoFetchError,
  type VideoInfo,
  VideoTooLongError,
} from "../ai-import/video.js";
import { createApp } from "../app.js";
import { createAuth } from "../auth.js";
import type { Feature, ProConfig } from "../pro.js";
import type { PushMessage, PushSender } from "../push.js";
import type { RevenueCatEvent } from "../revenuecat.js";
import { PageFetchError, type PageFetcher } from "../site-import/fetch-page.js";
import { memoryPhotoStore } from "./memory-photo-store.js";
import { createMockAi } from "./mock-ai.js";

/** The Authorization header the test API expects on RevenueCat webhooks. */
export const TEST_WEBHOOK_AUTH = "Bearer test-revenuecat-webhook-secret";

/** The migrated test database URL, or null when DB tests must skip. */
export const testDatabaseUrl = inject("databaseUrl");

/**
 * The API in-process over the test Postgres, with its typed client.
 * Call once per test file at module level, inside `describe.skipIf(!testDatabaseUrl)`.
 */
/** The HMAC secret for used Trial Imports in tests (ADR 0068). */
const TEST_TRIAL_IMPORT_SECRET = "test-trial-import-secret";

export function createTestApi({ withPhotos = true }: { withPhotos?: boolean } = {}) {
  // Skipped suites are still collected; the connection is lazy, so a placeholder URL is never used.
  const db = createDb(testDatabaseUrl ?? "postgres://skipped@localhost/skipped", { max: 2 });
  afterAll(() => db.close());

  const sentCodes = new Map<string, string>();
  const photos = memoryPhotoStore();
  const auth = createAuth({
    db,
    secret: "test-secret-not-used-anywhere-else-0123456789",
    baseURL: "http://localhost",
    appleClientIds: ["com.foodie.test"],
    googleClientIds: ["test.apps.googleusercontent.com"],
    // Fake ID tokens are unsigned; everything after the signature check runs for real.
    verifyIdToken: async () => true,
    sendEmailCode: async (email, code) => {
      sentCodes.set(email, code);
    },
    photos: withPhotos ? photos : null,
    trialImportSecret: TEST_TRIAL_IMPORT_SECRET,
  });
  /** What the fake RevenueCat REST API knows: User id → when `pro` ends (null: never). */
  const revenueCatSubscribers = new Map<string, Date | null>();
  /** FREE_FEATURES as the server sees it; tests add and remove features to open and close them. */
  const freeFeatures = new Set<Feature>();
  /** The fake RevenueCat's deletions; `failWith` makes the next ones throw, as when it is down. */
  const revenueCat = { deleted: [] as string[], failWith: null as Error | null };
  const pro: ProConfig = {
    webhookAuth: TEST_WEBHOOK_AUTH,
    freeFeatures,
    subscriberLookup: async (userId) =>
      revenueCatSubscribers.has(userId)
        ? { expiresAt: revenueCatSubscribers.get(userId) ?? null }
        : null,
    deleteSubscriber: async (userId) => {
      if (revenueCat.failWith) throw revenueCat.failWith;
      revenueCatSubscribers.delete(userId);
      revenueCat.deleted.push(userId);
    },
  };
  /** Pages Site Import can "fetch": URL → saved HTML. Any other URL fails as unreachable. */
  const pages = new Map<string, string>();
  const fetchPage: PageFetcher = async (url) => {
    const html = pages.get(url);
    if (html === undefined) throw new PageFetchError("unreachable");
    return { url, html };
  };
  const ai = createMockAi();
  const importQueue = createMemoryQueue();
  /** Videos AI Import can "read": link → what yt-dlp would have found. Any other link fails. */
  const videos = new Map<string, VideoInfo>();
  /** Video audio AI Import can "download": canonical link → audio, or "too_long". Else it fails. */
  const audios = new Map<string, VideoAudio | "too_long">();
  /** Pushes the fake push service "delivered", in order. */
  const pushes: { token: string; message: PushMessage }[] = [];
  const push = {
    sent: pushes,
    /** Tokens the fake service reports as no longer registered (the app was removed). */
    unregistered: new Set<string>(),
    /** When set, every send throws this, as an unreachable service would. */
    failWith: null as Error | null,
  };
  const pushSender: PushSender = async (tokens, message) => {
    if (push.failWith) throw push.failWith;
    return tokens.map((token) => {
      if (push.unregistered.has(token)) return "unregistered";
      pushes.push({ token, message });
      return "ok";
    });
  };
  const app = createApp({
    db,
    auth,
    pro,
    ai: ai.config,
    fetchPage,
    photos: withPhotos ? photos : null,
    trialImportSecret: TEST_TRIAL_IMPORT_SECRET,
    importQueue: importQueue.factory,
    fetchVideo: async (url) => {
      const video = videos.get(url);
      if (!video) throw new VideoFetchError("unavailable");
      return video;
    },
    fetchAudio: async (url) => {
      const audio = audios.get(url);
      if (audio === "too_long") throw new VideoTooLongError("over the download limit");
      if (!audio) throw new VideoFetchError("unavailable");
      return audio;
    },
    push: pushSender,
  });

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

  /** POSTs JSON to a Better Auth endpoint under /api/auth, with the session token if given. */
  function authPost(path: string, { token, body }: { token?: string; body: unknown }) {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return app.request(`/api/auth${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  }

  /** An unsigned ID token shaped like Apple's and Google's (accepted thanks to `verifyIdToken`). */
  function fakeIdToken(claims: { sub: string; email: string }) {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    return `${part({ alg: "RS256", kid: "test" })}.${part({ ...claims, email_verified: true, iat: now, exp: now + 600 })}.c2ln`;
  }

  function lastEmailCode(email: string): string {
    const code = sentCodes.get(email);
    if (!code) throw new Error(`No code was emailed to ${email}`);
    return code;
  }

  async function userExists(id: string) {
    const rows = await db.select().from(schema.users).where(eq(schema.users.id, id));
    return rows.length > 0;
  }

  async function householdExists(id: string) {
    const rows = await db.select().from(schema.households).where(eq(schema.households.id, id));
    return rows.length > 0;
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
    authPost,
    fakeIdToken,
    lastEmailCode,
    emailCodeSent: (email: string) => sentCodes.has(email),
    userExists,
    householdExists,
    revenueCatSubscribers,
    revenueCat,
    freeFeatures,
    /** The in-memory photo store (unused by the app when `withPhotos` is false). */
    photos,
    pages,
    /** The mock models behind the AI gateway (no network). */
    ai,
    /** Queued AI Import jobs; `importQueue.runAll()` runs them. */
    importQueue,
    videos,
    audios,
    /** The fake Expo Push Service. */
    push,
  };
}
