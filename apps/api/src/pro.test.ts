import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { requireCaller } from "./caller.js";
import { type Feature, PRO_REQUIRED, proGuard, readProConfig } from "./pro.js";
import type { RevenueCatEvent } from "./revenuecat.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();
const DAY = 24 * 60 * 60 * 1000;

/** A Pro-only route as a later AI feature would declare it. */
function featureApp(freeFeatures: Feature[] = []) {
  const requirePro = proGuard(api.db, {
    webhookAuth: null,
    freeFeatures: new Set(freeFeatures),
    subscriberLookup: null,
    deleteSubscriber: null,
  });
  return new Hono().post(
    "/ai-import",
    requireCaller(api.auth, api.db),
    requirePro("ai-import"),
    (c) => c.json({ ok: true }, 200),
  );
}

let eventCount = 0;
/** A RevenueCat event for the yearly product, which carries the `pro` entitlement. */
function rcEvent(userId: string, overrides: Partial<RevenueCatEvent>): RevenueCatEvent {
  eventCount += 1;
  return {
    id: `evt-${eventCount}-${userId}`,
    type: "INITIAL_PURCHASE",
    app_user_id: userId,
    entitlement_ids: ["pro"],
    event_timestamp_ms: Date.now(),
    expiration_at_ms: Date.now() + 365 * DAY,
    ...overrides,
  };
}

async function newGuest() {
  const token = await api.signInAsGuest();
  const me = await (await api.clientFor(token).me.$get()).json();
  return { token, userId: me.user.id };
}

async function isPro(token: string) {
  const me = await (await api.clientFor(token).me.$get()).json();
  return me.user.isPro;
}

async function callFeature(token: string, app = featureApp()) {
  return app.request("/ai-import", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

describe.skipIf(!testDatabaseUrl)("Pro entitlement (real Postgres)", () => {
  it("a new Guest has no Pro and gets pro_required from a Pro feature", async () => {
    const { token } = await newGuest();

    expect(await isPro(token)).toBe(false);
    const res = await callFeature(token);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: PRO_REQUIRED, feature: "ai-import" });
  });

  it("a purchase grants Pro and opens Pro features", async () => {
    const { token, userId } = await newGuest();

    const res = await api.sendRevenueCatEvent(rcEvent(userId, { type: "INITIAL_PURCHASE" }));

    expect(res.status).toBe(200);
    expect(await isPro(token)).toBe(true);
    expect((await callFeature(token)).status).toBe(200);
  });

  it("a renewal extends Pro after the previous period has run out", async () => {
    const { token, userId } = await newGuest();
    const start = Date.now() - 40 * DAY;
    await api.sendRevenueCatEvent(
      rcEvent(userId, { event_timestamp_ms: start, expiration_at_ms: start + 30 * DAY }),
    );
    expect(await isPro(token)).toBe(false);

    await api.sendRevenueCatEvent(
      rcEvent(userId, {
        type: "RENEWAL",
        event_timestamp_ms: start + 30 * DAY,
        expiration_at_ms: start + 60 * DAY,
      }),
    );

    expect(await isPro(token)).toBe(true);
  });

  it("an expiration revokes Pro", async () => {
    const { token, userId } = await newGuest();
    await api.sendRevenueCatEvent(rcEvent(userId, { event_timestamp_ms: Date.now() - 1000 }));

    await api.sendRevenueCatEvent(
      rcEvent(userId, { type: "EXPIRATION", expiration_at_ms: Date.now() - 1 }),
    );

    expect(await isPro(token)).toBe(false);
    expect((await callFeature(token)).status).toBe(403);
  });

  it("a refund revokes Pro at once", async () => {
    const { token, userId } = await newGuest();
    await api.sendRevenueCatEvent(rcEvent(userId, { event_timestamp_ms: Date.now() - 1000 }));

    await api.sendRevenueCatEvent(
      rcEvent(userId, { type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" }),
    );

    expect(await isPro(token)).toBe(false);
  });

  it("a cancellation keeps Pro until the end of the paid period", async () => {
    const { token, userId } = await newGuest();
    await api.sendRevenueCatEvent(rcEvent(userId, { event_timestamp_ms: Date.now() - 1000 }));

    await api.sendRevenueCatEvent(
      rcEvent(userId, { type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE" }),
    );

    expect(await isPro(token)).toBe(true);
  });

  it("a retried event changes nothing", async () => {
    const { token, userId } = await newGuest();
    const purchase = rcEvent(userId, {});

    expect((await api.sendRevenueCatEvent(purchase)).status).toBe(200);
    expect((await api.sendRevenueCatEvent(purchase)).status).toBe(200);

    expect(await isPro(token)).toBe(true);
  });

  it("an older event arriving late does not undo a newer one", async () => {
    const { token, userId } = await newGuest();
    const now = Date.now();
    await api.sendRevenueCatEvent(rcEvent(userId, { event_timestamp_ms: now }));

    await api.sendRevenueCatEvent(
      rcEvent(userId, {
        type: "EXPIRATION",
        event_timestamp_ms: now - DAY,
        expiration_at_ms: now - DAY,
      }),
    );

    expect(await isPro(token)).toBe(true);
  });

  it("rejects a webhook with a wrong or missing Authorization header", async () => {
    const { token, userId } = await newGuest();

    const wrong = await api.sendRevenueCatEvent(rcEvent(userId, {}), "Bearer guessed");
    const missing = await api.sendRevenueCatEvent(rcEvent(userId, {}), "");

    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(await isPro(token)).toBe(false);
  });

  it("rejects a body that is not a RevenueCat event", async () => {
    const res = await api.app.request("/webhooks/revenuecat", {
      method: "POST",
      headers: { Authorization: "Bearer test-revenuecat-webhook-secret" },
      body: "{}",
    });
    expect(res.status).toBe(400);
  });

  it("accepts events for app user ids it does not know", async () => {
    const res = await api.sendRevenueCatEvent(rcEvent("$RCAnonymousID:abc", {}));
    expect(res.status).toBe(200);
  });

  it("a feature made free in the server config is open without Pro", async () => {
    const { token } = await newGuest();
    expect((await callFeature(token, featureApp(["ai-import"]))).status).toBe(200);
  });

  async function refresh(token: string) {
    return api.clientFor(token).me.pro.refresh.$post();
  }

  it("a refresh grants Pro that RevenueCat knows before any webhook", async () => {
    const { token, userId } = await newGuest();
    api.revenueCatSubscribers.set(userId, new Date(Date.now() + 365 * DAY));

    const res = await refresh(token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ isPro: true });
    expect((await callFeature(token)).status).toBe(200);
  });

  it("a refresh of a User RevenueCat has no Pro for changes nothing", async () => {
    const { token } = await newGuest();

    expect(await (await refresh(token)).json()).toEqual({ isPro: false });
    expect(await isPro(token)).toBe(false);
  });

  it("a refresh after a restore on a new device moves Pro to the new Guest", async () => {
    const old = await newGuest();
    const yearEnd = Date.now() + 365 * DAY;
    await api.sendRevenueCatEvent(rcEvent(old.userId, { expiration_at_ms: yearEnd }));
    const fresh = await newGuest();

    // RevenueCat moves the purchase on restore and tells us about the old owner only.
    api.revenueCatSubscribers.set(fresh.userId, new Date(yearEnd));
    await api.sendRevenueCatEvent(
      rcEvent(fresh.userId, {
        type: "TRANSFER",
        entitlement_ids: null,
        transferred_from: [old.userId],
        transferred_to: [fresh.userId],
      }),
    );
    await refresh(fresh.token);

    expect(await isPro(old.token)).toBe(false);
    expect(await isPro(fresh.token)).toBe(true);
  });

  it("a later webhook still wins over a refresh", async () => {
    const { token, userId } = await newGuest();
    api.revenueCatSubscribers.set(userId, new Date(Date.now() + 30 * DAY));
    await refresh(token);

    await api.sendRevenueCatEvent(
      rcEvent(userId, {
        type: "EXPIRATION",
        event_timestamp_ms: Date.now() + 1000,
        expiration_at_ms: Date.now() - 1000,
      }),
    );

    expect(await isPro(token)).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("Free features on GET /me (real Postgres)", () => {
  async function freeFeatures(token: string) {
    const me = await (await api.clientFor(token).me.$get()).json();
    return me.user.freeFeatures;
  }

  it("lists no free features by default", async () => {
    const { token } = await newGuest();

    expect(await freeFeatures(token)).toEqual([]);
  });

  it("lists the features the server opened, and drops them once closed again", async () => {
    const { token } = await newGuest();

    api.freeFeatures.add("ai-import");
    api.freeFeatures.add("nutritionist");
    try {
      expect((await freeFeatures(token)).sort()).toEqual(["ai-import", "nutritionist"]);
    } finally {
      api.freeFeatures.clear();
    }

    expect(await freeFeatures(token)).toEqual([]);
  });

  it("lists them for a User without Pro next to isPro", async () => {
    const { token } = await newGuest();
    api.freeFeatures.add("recipe-translation");
    try {
      const me = await (await api.clientFor(token).me.$get()).json();
      expect(me.user.isPro).toBe(false);
      expect(me.user.freeFeatures).toEqual(["recipe-translation"]);
    } finally {
      api.freeFeatures.clear();
    }
  });
});

describe("readProConfig", () => {
  it("makes every feature Pro only by default", () => {
    expect(readProConfig({})).toEqual({
      webhookAuth: null,
      freeFeatures: new Set(),
      subscriberLookup: null,
      deleteSubscriber: null,
    });
  });

  it("turns on the RevenueCat lookup and deletion with the secret API key", () => {
    const config = readProConfig({ REVENUECAT_SECRET_API_KEY: "sk_x" });
    expect(config.subscriberLookup).toBeTypeOf("function");
    expect(config.deleteSubscriber).toBeTypeOf("function");
  });

  it("reads the webhook secret and free features", () => {
    const config = readProConfig({
      REVENUECAT_WEBHOOK_AUTH: "Bearer s3cret",
      FREE_FEATURES: "ai-import, nutritionist",
    });
    expect(config.webhookAuth).toBe("Bearer s3cret");
    expect([...config.freeFeatures]).toEqual(["ai-import", "nutritionist"]);
  });

  it("fails on an unknown feature name", () => {
    expect(() => readProConfig({ FREE_FEATURES: "ai-imprt" })).toThrow(/unknown feature/);
  });
});
