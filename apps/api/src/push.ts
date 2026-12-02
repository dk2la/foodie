import { type Db, schema } from "@foodie/db";
import type { NotificationType } from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CallerEnv } from "./caller.js";
import { wantsNotification } from "./notification-settings.js";
import { requireDb } from "./require-db.js";

// Remote push notifications (ADR 0057): devices register their Expo push token for the User,
// and server code calls `notify(userId, message)` to reach all of that User's devices through
// the Expo Push Service, which forwards to APNs and FCM.

const { pushTokens } = schema;

/** What a push shows, already in the User's language. */
export type PushMessage = {
  title: string;
  body: string;
  /** The app route the notification opens when tapped, e.g. `/imports/drafts/<id>`. */
  url: string;
  /** The Android notification channel the app created for it. */
  channelId: string;
  /** Its type in the User's notification settings: not sent when they turned it off. */
  type: NotificationType;
};

/** The service's answer for one token: delivered to it, or the device is gone for good. */
export type PushResult = "ok" | "unregistered" | "error";

/** Sends one message to each token; answers one result per token, in order. */
export type PushSender = (tokens: string[], message: PushMessage) => Promise<PushResult[]>;

/** Pushes a message to every device of a User. Never throws: a push is best effort. */
export type Notify = (userId: string, message: PushMessage) => Promise<void>;

/** Off: no push goes out (no database, or a test that does not look at pushes). */
export const noNotify: Notify = async () => {};

/** Expo push tokens look like `ExponentPushToken[...]` (or `ExpoPushToken[...]`). */
export const PUSH_TOKEN = /^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/;

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** The Expo Push Service takes at most 100 messages per request. */
const EXPO_PUSH_BATCH = 100;

type ExpoTicket = { status: "ok" } | { status: "error"; details?: { error?: string } };

/**
 * The Expo Push Service. `accessToken` (EXPO_ACCESS_TOKEN) is needed only once "enhanced push
 * security" is on for the project; without it the service accepts any sender of a valid token.
 */
export function expoPushSender(
  { accessToken }: { accessToken?: string } = {},
  fetchFn: typeof fetch = fetch,
): PushSender {
  return async (tokens, message) => {
    const results: PushResult[] = [];
    for (let i = 0; i < tokens.length; i += EXPO_PUSH_BATCH) {
      const batch = tokens.slice(i, i + EXPO_PUSH_BATCH);
      const res = await fetchFn(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(
          batch.map((to) => ({
            to,
            title: message.title,
            body: message.body,
            data: { url: message.url },
            sound: "default",
            channelId: message.channelId,
          })),
        ),
      });
      if (!res.ok) {
        throw new Error(`Expo Push answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
      }
      const { data } = (await res.json()) as { data: ExpoTicket[] };
      for (const ticket of data) {
        if (ticket.status === "ok") results.push("ok");
        else if (ticket.details?.error === "DeviceNotRegistered") results.push("unregistered");
        else results.push("error");
      }
    }
    return results;
  };
}

/** Expo Push with `EXPO_ACCESS_TOKEN` when it is set. */
export function readPushSender(env: Record<string, string | undefined>): PushSender {
  return expoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN || undefined });
}

/**
 * `notify(userId, message)` over the User's registered devices. Tokens the service reports as
 * no longer registered (app removed, push turned off) are deleted. Nothing is sent when the User
 * turned the message's type off in their notification settings (ADR 0063). Errors are logged and
 * reported, never thrown, so whatever triggered the push carries on.
 */
export function pushNotifier(db: Db, send: PushSender): Notify {
  return async (userId, message) => {
    try {
      if (!(await wantsNotification(db, userId, message.type))) return;
      const rows = await db
        .select({ token: pushTokens.token })
        .from(pushTokens)
        .where(eq(pushTokens.userId, userId));
      if (rows.length === 0) return;
      const tokens = rows.map((r) => r.token);
      const results = await send(tokens, message);
      const gone = tokens.filter((_, i) => results[i] === "unregistered");
      if (gone.length > 0) {
        await db
          .delete(pushTokens)
          .where(and(eq(pushTokens.userId, userId), inArray(pushTokens.token, gone)));
      }
    } catch (error) {
      console.error(`Push to User ${userId} failed`, error);
      Sentry.captureException(error);
    }
  };
}

const tokenBody = z.object({ token: z.string().regex(PUSH_TOKEN) });

/**
 * `PUT /push-tokens` registers this device's token for the caller (moving it from whoever had it
 * before); `DELETE /push-tokens` removes it, e.g. when the user turns notifications off.
 */
export function pushTokenRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .put("/", zValidator("json", tokenBody), async (c) => {
      const { token } = c.req.valid("json");
      const { userId } = c.var.caller;
      await requireDb(db)
        .insert(pushTokens)
        .values({ token, userId })
        .onConflictDoUpdate({
          target: pushTokens.token,
          set: { userId, updatedAt: sql`now()` },
        });
      return c.body(null, 204);
    })
    .delete("/", zValidator("json", tokenBody), async (c) => {
      const { token } = c.req.valid("json");
      await requireDb(db)
        .delete(pushTokens)
        .where(and(eq(pushTokens.token, token), eq(pushTokens.userId, c.var.caller.userId)));
      return c.body(null, 204);
    });
}
