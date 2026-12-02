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
