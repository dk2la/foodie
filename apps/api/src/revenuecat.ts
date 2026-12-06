import type { AnalyticsEvents } from "@foodie/shared";

// RevenueCat webhook events and what each one does to an entitlement (ADR 0008).
// Event reference: https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields

/** The fields of a RevenueCat webhook event that entitlement state depends on. */
export type RevenueCatEvent = {
  id: string;
  type: string;
  /** Our User id: the app logs in to RevenueCat with it. */
  app_user_id?: string;
  entitlement_ids?: string[] | null;
  event_timestamp_ms: number;
  expiration_at_ms?: number | null;
  cancel_reason?: string;
  transferred_from?: string[];
  transferred_to?: string[];
  /** `TRIAL`, `INTRO`, `NORMAL`, ... */
  period_type?: string;
  /** On a RENEWAL: the free trial has turned into a paid period. */
  is_trial_conversion?: boolean;
};

/** New access for one User: the entitlement is active until `expiresAt` (null: forever). */
export type EntitlementUpdate = { userId: string; expiresAt: Date | null };

/** Events that start or extend access until `expiration_at_ms`. */
const GRANTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "PRODUCT_CHANGE",
  "NON_RENEWING_PURCHASE",
  "SUBSCRIPTION_EXTENDED",
  "TEMPORARY_ENTITLEMENT_GRANT",
]);

/** A refund arrives as a CANCELLATION with this reason and ends access immediately. */
const REFUND_REASON = "CUSTOMER_SUPPORT";

/**
 * What the event does to `entitlement`. Each update sets state rather than toggling it,
 * so applying the same event twice is harmless.
 */
export function entitlementUpdates(
  event: RevenueCatEvent,
  entitlement: string,
): EntitlementUpdate[] {
  const at = new Date(event.event_timestamp_ms);

  // A transfer moves purchases to another app user id: the previous owners lose access.
  // The new owner gets it from the purchase's next event.
  if (event.type === "TRANSFER") {
    return (event.transferred_from ?? []).map((userId) => ({ userId, expiresAt: at }));
  }

  const userId = event.app_user_id;
  if (!userId || !event.entitlement_ids?.includes(entitlement)) return [];
  const expiration = event.expiration_at_ms == null ? null : new Date(event.expiration_at_ms);

  if (GRANTS.has(event.type)) return [{ userId, expiresAt: expiration }];
  if (event.type === "CANCELLATION") {
    return [{ userId, expiresAt: event.cancel_reason === REFUND_REASON ? at : expiration }];
  }
  if (event.type === "EXPIRATION") {
    return [{ userId, expiresAt: expiration && expiration < at ? expiration : at }];
  }
  return [];
}

type ProAnalyticsEvent = {
  [E in "pro_purchased" | "pro_renewed" | "pro_expired"]: {
    userId: string;
    event: E;
    properties: AnalyticsEvents[E];
  };
}["pro_purchased" | "pro_renewed" | "pro_expired"];

/**
 * The product event the webhook event means for `entitlement`, if any: purchases, renewals and
 * expirations, for the conversion to Pro in PostHog. Anonymous RevenueCat users are skipped.
 */
export function analyticsEventOf(
  event: RevenueCatEvent,
  entitlement: string,
): ProAnalyticsEvent | null {
  const userId = event.app_user_id;
  if (!userId || userId.startsWith("$RCAnonymousID")) return null;
  if (!event.entitlement_ids?.includes(entitlement)) return null;
  switch (event.type) {
    case "INITIAL_PURCHASE":
      return {
        userId,
        event: "pro_purchased",
        properties: { trial: event.period_type === "TRIAL" },
      };
    case "RENEWAL":
      return {
        userId,
        event: "pro_renewed",
        properties: { trial_conversion: event.is_trial_conversion === true },
      };
    case "EXPIRATION":
      return { userId, event: "pro_expired", properties: {} };
    default:
      return null;
  }
}

/** The event inside a webhook body, or null when the body is not a RevenueCat event. */
export function parseWebhookEvent(body: unknown): RevenueCatEvent | null {
  if (typeof body !== "object" || body === null || !("event" in body)) return null;
  const event = body.event as Partial<RevenueCatEvent> | null;
  if (
    typeof event !== "object" ||
    event === null ||
    typeof event.id !== "string" ||
    typeof event.type !== "string" ||
    typeof event.event_timestamp_ms !== "number"
  ) {
    return null;
  }
  return event as RevenueCatEvent;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Asks RevenueCat whether a User has an entitlement right now: when it ends (null: never),
 * or null when they have never had it. Used when webhooks can't tell yet (ADR 0020).
 */
export type SubscriberLookup = (
  appUserId: string,
  entitlement: string,
) => Promise<{ expiresAt: Date | null } | null>;

type SubscriberEntitlement = {
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
};

/** Deletes a User's subscriber record in RevenueCat (ADR 0017); throws when it couldn't. */
export type SubscriberDeleter = (appUserId: string) => Promise<void>;

/**
 * A deleter over the RevenueCat REST API (`DELETE /v1/subscribers/{id}`) with the secret API
 * key. A subscriber RevenueCat doesn't know counts as deleted.
 */
export function revenueCatSubscriberDeleter(
  secretKey: string,
  fetch: Fetch = globalThis.fetch,
): SubscriberDeleter {
  return async (appUserId) => {
    const res = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${secretKey}` } },
    );
    if (!res.ok && res.status !== 404) {
      throw new Error(`RevenueCat subscriber deletion failed with HTTP ${res.status}`);
    }
  };
}

/** A lookup over the RevenueCat REST API (`GET /v1/subscribers/{id}`) with the secret API key. */
export function revenueCatSubscriberLookup(
  secretKey: string,
  fetch: Fetch = globalThis.fetch,
): SubscriberLookup {
  return async (appUserId, entitlement) => {
    const res = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`,
      { headers: { Authorization: `Bearer ${secretKey}` } },
    );
    if (!res.ok) throw new Error(`RevenueCat subscriber lookup failed with HTTP ${res.status}`);
    const body = (await res.json()) as {
      subscriber?: { entitlements?: Record<string, SubscriberEntitlement> };
    };
    const found = body.subscriber?.entitlements?.[entitlement];
    if (!found) return null;
    const ends = [found.expires_date, found.grace_period_expires_date];
    if (ends[0] == null) return { expiresAt: null };
    const times = ends.filter((d): d is string => typeof d === "string").map((d) => Date.parse(d));
    return { expiresAt: new Date(Math.max(...times)) };
  };
}
