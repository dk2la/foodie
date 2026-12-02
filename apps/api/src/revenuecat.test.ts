import { describe, expect, it } from "vitest";
import { entitlementUpdates, parseWebhookEvent, type RevenueCatEvent } from "./revenuecat.js";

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
