import { type Db, schema } from "@foodie/db";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { analytics } from "./analytics.js";
import type { CallerEnv } from "./caller.js";
import {
  analyticsEventOf,
  entitlementUpdates,
  parseWebhookEvent,
  type RevenueCatEvent,
  revenueCatSubscriberDeleter,
  revenueCatSubscriberLookup,
  type SubscriberDeleter,
  type SubscriberLookup,
} from "./revenuecat.js";
import { sameSecret } from "./secrets.js";

const { entitlements, users } = schema;

/** The RevenueCat entitlement that unlocks Pro (GLOSSARY: Pro). */
export const PRO_ENTITLEMENT = "pro";

/** Features that can be gated behind Pro. Each one is Pro only unless listed in `FREE_FEATURES`. */
export const FEATURES = ["ai-import", "nutritionist", "recipe-translation"] as const;
export type Feature = (typeof FEATURES)[number];

/** The error a Pro-only route answers without Pro: the app shows the paywall on it. */
export const PRO_REQUIRED = "pro_required";

export type ProConfig = {
  /** REVENUECAT_WEBHOOK_AUTH: the exact Authorization header RevenueCat sends. Null: webhook answers 503. */
  webhookAuth: string | null;
  /** FREE_FEATURES: features opened to everyone, without a release (ADR 0008). */
  freeFeatures: ReadonlySet<Feature>;
  /** From REVENUECAT_SECRET_API_KEY: asks RevenueCat directly. Null: `POST /me/pro/refresh` answers 503. */
  subscriberLookup: SubscriberLookup | null;
  /** Deletes the User's RevenueCat subscriber with their account (ADR 0017). Null: not configured. */
  deleteSubscriber: SubscriberDeleter | null;
};

/** Reads the Pro config from the environment; fails on an unknown feature name so a typo can't lock or open things. */
export function readProConfig(env: Record<string, string | undefined>): ProConfig {
  const names = (env.FREE_FEATURES ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  for (const name of names) {
    if (!(FEATURES as readonly string[]).includes(name)) {
      throw new Error(
        `FREE_FEATURES: unknown feature "${name}", expected one of ${FEATURES.join(", ")}`,
      );
    }
  }
  return {
    webhookAuth: env.REVENUECAT_WEBHOOK_AUTH || null,
    freeFeatures: new Set(names as Feature[]),
    subscriberLookup: env.REVENUECAT_SECRET_API_KEY
      ? revenueCatSubscriberLookup(env.REVENUECAT_SECRET_API_KEY)
      : null,
    deleteSubscriber: env.REVENUECAT_SECRET_API_KEY
      ? revenueCatSubscriberDeleter(env.REVENUECAT_SECRET_API_KEY)
      : null,
  };
}

/** Whether the User has the entitlement right now. */
export async function hasEntitlement(db: Db, userId: string, entitlement = PRO_ENTITLEMENT) {
  const [row] = await db
    .select({ userId: entitlements.userId })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, userId),
        eq(entitlements.entitlement, entitlement),
        or(isNull(entitlements.expiresAt), gt(entitlements.expiresAt, sql`now()`)),
      ),
    );
  return row !== undefined;
}

/**
 * Builds `requirePro(feature)`: middleware for a route of a Pro feature, placed after `requireCaller`.
 * Without the `pro` entitlement it answers 403 `{ error: "pro_required", feature }`,
 * unless the server config has made the feature free.
 */
export function proGuard(db: Db | null, config: ProConfig) {
  return (feature: Feature) =>
    createMiddleware<CallerEnv>(async (c, next) => {
      if (!config.freeFeatures.has(feature)) {
        if (!db) return c.json({ error: "database is not configured" as const }, 503);
        if (!(await hasEntitlement(db, c.var.caller.userId))) {
          return c.json({ error: PRO_REQUIRED, feature }, 403);
        }
      }
      await next();
    });
}

/** Stores what the event does to the `pro` entitlement. Older events than the stored one change nothing. */
export async function applyRevenueCatEvent(db: Db, event: RevenueCatEvent) {
  const updates = entitlementUpdates(event, PRO_ENTITLEMENT);
  if (updates.length === 0) return;

  // RevenueCat may know app user ids we don't (anonymous RevenueCat ids, deleted Users): skip those.
  const known = await db
    .select({ id: users.id })
    .from(users)
    .where(
      inArray(
        users.id,
        updates.map((u) => u.userId),
      ),
    );
  const knownIds = new Set(known.map((u) => u.id));
  const eventAt = new Date(event.event_timestamp_ms);

  for (const { userId, expiresAt } of updates) {
    if (knownIds.has(userId)) await storeEntitlement(db, userId, expiresAt, eventAt, event.id);
  }
}

/**
 * Asks RevenueCat for the User's `pro` entitlement and stores it, for when no webhook has told
 * us yet: right after a purchase, or after a restore moved purchases to this User (ADR 0020).
 * Returns whether the User has Pro now.
 */
export async function refreshEntitlement(db: Db, lookup: SubscriberLookup, userId: string) {
  const found = await lookup(userId, PRO_ENTITLEMENT);
  // Never had it: nothing to store; whatever is stored came from RevenueCat too.
  if (found) await storeEntitlement(db, userId, found.expiresAt, new Date(), "refresh");
  return hasEntitlement(db, userId);
}

async function storeEntitlement(
  db: Db,
  userId: string,
  expiresAt: Date | null,
  at: Date,
  eventId: string,
) {
  await db
    .insert(entitlements)
    .values({
      userId,
      entitlement: PRO_ENTITLEMENT,
      expiresAt,
      lastEventAt: at,
      lastEventId: eventId,
    })
    .onConflictDoUpdate({
      target: [entitlements.userId, entitlements.entitlement],
      set: { expiresAt, lastEventAt: at, lastEventId: eventId, updatedAt: sql`now()` },
      // Webhooks can arrive out of order or be retried: never let an older state win.
      setWhere: sql`${entitlements.lastEventAt} <= excluded.last_event_at`,
    });
}

/**
 * `POST /webhooks/revenuecat`: RevenueCat sends every subscription event here with the
 * Authorization header configured in its dashboard. Answers 200 for any accepted event,
 * including ones that change nothing, so RevenueCat stops retrying.
 */
export function revenueCatWebhook(db: Db | null, config: ProConfig) {
  return new Hono().post("/revenuecat", async (c) => {
    if (!db || !config.webhookAuth) return c.json({ error: "webhook is not configured" }, 503);
    if (!sameSecret(c.req.header("Authorization") ?? "", config.webhookAuth)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const event = parseWebhookEvent(await c.req.json().catch(() => null));
    if (!event) return c.json({ error: "not a RevenueCat event" }, 400);

    await applyRevenueCatEvent(db, event);
    const tracked = analyticsEventOf(event, PRO_ENTITLEMENT);
    if (tracked) await analytics.track(tracked.userId, tracked.event, tracked.properties);
    return c.json({ ok: true }, 200);
  });
}
