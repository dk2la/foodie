import { describe, expect, it } from "vitest";
import {
  analyticsEventOf,
  entitlementUpdates,
  parseWebhookEvent,
  type RevenueCatEvent,
  revenueCatSubscriberDeleter,
  revenueCatSubscriberLookup,
} from "./revenuecat.js";

const T0 = Date.UTC(2026, 11, 1);
const DAY = 24 * 60 * 60 * 1000;

function event(overrides: Partial<RevenueCatEvent>): RevenueCatEvent {
  return {
    id: "evt-1",
    type: "INITIAL_PURCHASE",
    app_user_id: "user-1",
    entitlement_ids: ["pro"],
    event_timestamp_ms: T0,
    expiration_at_ms: T0 + 30 * DAY,
    ...overrides,
  };
}

describe("entitlementUpdates", () => {
  it.each([
    "INITIAL_PURCHASE",
    "RENEWAL",
    "UNCANCELLATION",
    "PRODUCT_CHANGE",
    "SUBSCRIPTION_EXTENDED",
  ])("%s grants pro until the expiration", (type) => {
    expect(entitlementUpdates(event({ type }), "pro")).toEqual([
      { userId: "user-1", expiresAt: new Date(T0 + 30 * DAY) },
    ]);
  });

  it("a purchase without expiration grants pro forever", () => {
    const updates = entitlementUpdates(
      event({ type: "NON_RENEWING_PURCHASE", expiration_at_ms: null }),
      "pro",
    );
    expect(updates).toEqual([{ userId: "user-1", expiresAt: null }]);
  });

  it("a cancellation keeps pro until the end of the paid period", () => {
    const updates = entitlementUpdates(
      event({ type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE" }),
      "pro",
    );
    expect(updates).toEqual([{ userId: "user-1", expiresAt: new Date(T0 + 30 * DAY) }]);
  });

  it("a refund revokes pro at once", () => {
    const updates = entitlementUpdates(
      event({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" }),
      "pro",
    );
    expect(updates).toEqual([{ userId: "user-1", expiresAt: new Date(T0) }]);
  });

  it("an expiration revokes pro", () => {
    const updates = entitlementUpdates(
      event({ type: "EXPIRATION", event_timestamp_ms: T0 + 31 * DAY }),
      "pro",
    );
    expect(updates).toEqual([{ userId: "user-1", expiresAt: new Date(T0 + 30 * DAY) }]);
  });

  it("a transfer revokes pro from the previous owners", () => {
    const updates = entitlementUpdates(
      event({ type: "TRANSFER", transferred_from: ["old-1", "old-2"], transferred_to: ["user-1"] }),
      "pro",
    );
    expect(updates).toEqual([
      { userId: "old-1", expiresAt: new Date(T0) },
      { userId: "old-2", expiresAt: new Date(T0) },
    ]);
  });

  it("ignores products without the entitlement", () => {
    expect(entitlementUpdates(event({ entitlement_ids: ["other"] }), "pro")).toEqual([]);
    expect(entitlementUpdates(event({ entitlement_ids: null }), "pro")).toEqual([]);
  });

  it("ignores events that do not change access", () => {
    expect(entitlementUpdates(event({ type: "BILLING_ISSUE" }), "pro")).toEqual([]);
    expect(entitlementUpdates(event({ type: "TEST" }), "pro")).toEqual([]);
  });
});

describe("analyticsEventOf", () => {
  it("reports a first purchase, telling a trial apart", () => {
    expect(analyticsEventOf(event({ period_type: "TRIAL" }), "pro")).toEqual({
      userId: "user-1",
      event: "pro_purchased",
      properties: { trial: true },
    });
    expect(analyticsEventOf(event({ period_type: "NORMAL" }), "pro")?.properties).toEqual({
      trial: false,
    });
  });

  it("reports renewals, telling a trial conversion apart", () => {
    expect(analyticsEventOf(event({ type: "RENEWAL", is_trial_conversion: true }), "pro")).toEqual({
      userId: "user-1",
      event: "pro_renewed",
      properties: { trial_conversion: true },
    });
    expect(analyticsEventOf(event({ type: "RENEWAL" }), "pro")?.properties).toEqual({
      trial_conversion: false,
    });
  });

  it("reports an expiration", () => {
    expect(analyticsEventOf(event({ type: "EXPIRATION" }), "pro")?.event).toBe("pro_expired");
  });

  it("ignores other events, other entitlements and anonymous RevenueCat users", () => {
    expect(analyticsEventOf(event({ type: "CANCELLATION" }), "pro")).toBeNull();
    expect(analyticsEventOf(event({ entitlement_ids: ["other"] }), "pro")).toBeNull();
    expect(analyticsEventOf(event({ app_user_id: "$RCAnonymousID:abc" }), "pro")).toBeNull();
    expect(analyticsEventOf(event({ app_user_id: undefined }), "pro")).toBeNull();
  });
});

describe("parseWebhookEvent", () => {
  it("reads the event from the webhook body", () => {
    const body = { api_version: "1.0", event: event({}) };
    expect(parseWebhookEvent(body)).toEqual(event({}));
  });

  it.each([null, {}, { event: {} }, { event: { id: "x", type: "RENEWAL" } }])(
    "rejects a malformed body %j",
    (body) => {
      expect(parseWebhookEvent(body)).toBeNull();
    },
  );
});

describe("revenueCatSubscriberDeleter", () => {
  function deleterAnswering(status: number) {
    const calls: { url: string; method: string | undefined; auth: string | null }[] = [];
    const deleteSubscriber = revenueCatSubscriberDeleter("sk_test", async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method,
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return new Response("{}", { status });
    });
    return { deleteSubscriber, calls };
  }

  it("deletes the subscriber through the REST API with the secret key", async () => {
    const { deleteSubscriber, calls } = deleterAnswering(200);

    await deleteSubscriber("user/1");

    expect(calls).toEqual([
      {
        url: "https://api.revenuecat.com/v1/subscribers/user%2F1",
        method: "DELETE",
        auth: "Bearer sk_test",
      },
    ]);
  });

  it("treats a subscriber RevenueCat doesn't know as deleted", async () => {
    const { deleteSubscriber } = deleterAnswering(404);

    await expect(deleteSubscriber("user-1")).resolves.toBeUndefined();
  });

  it("throws when RevenueCat answers with an error", async () => {
    const { deleteSubscriber } = deleterAnswering(503);

    await expect(deleteSubscriber("user-1")).rejects.toThrow(/503/);
  });
});

describe("revenueCatSubscriberLookup", () => {
  function lookupAnswering(status: number, body: unknown) {
    const calls: { url: string; auth: string | null }[] = [];
    const lookup = revenueCatSubscriberLookup("sk_test", async (input, init) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get("Authorization") });
      return new Response(JSON.stringify(body), { status });
    });
    return { lookup, calls };
  }

  it("asks RevenueCat for the subscriber with the secret key", async () => {
    const { lookup, calls } = lookupAnswering(200, { subscriber: { entitlements: {} } });

    await lookup("user/1", "pro");

    expect(calls).toEqual([
      { url: "https://api.revenuecat.com/v1/subscribers/user%2F1", auth: "Bearer sk_test" },
    ]);
  });

  it("returns when the entitlement ends", async () => {
    const { lookup } = lookupAnswering(200, {
      subscriber: { entitlements: { pro: { expires_date: "2027-01-01T00:00:00Z" } } },
    });

    expect(await lookup("user-1", "pro")).toEqual({
      expiresAt: new Date("2027-01-01T00:00:00Z"),
    });
  });

  it("counts a grace period as access", async () => {
    const { lookup } = lookupAnswering(200, {
      subscriber: {
        entitlements: {
          pro: {
            expires_date: "2027-01-01T00:00:00Z",
            grace_period_expires_date: "2027-01-17T00:00:00Z",
          },
        },
      },
    });

    expect(await lookup("user-1", "pro")).toEqual({
      expiresAt: new Date("2027-01-17T00:00:00Z"),
    });
  });

  it("returns a null end for a lifetime entitlement", async () => {
    const { lookup } = lookupAnswering(200, {
      subscriber: { entitlements: { pro: { expires_date: null } } },
    });

    expect(await lookup("user-1", "pro")).toEqual({ expiresAt: null });
  });

  it("returns null when the subscriber never had the entitlement", async () => {
    const { lookup } = lookupAnswering(200, { subscriber: { entitlements: { other: {} } } });

    expect(await lookup("user-1", "pro")).toBeNull();
  });

  it("throws when RevenueCat answers with an error", async () => {
    const { lookup } = lookupAnswering(500, {});

    await expect(lookup("user-1", "pro")).rejects.toThrow(/500/);
  });
});
