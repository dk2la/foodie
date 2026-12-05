import { type Db, schema } from "@foodie/db";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type NotificationType,
  notificationSettingsSchema,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { eq, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import type { CallerEnv } from "./caller.js";
import { requireDb } from "./require-db.js";

// The User's notification settings (ADR 0063). The app schedules the Meal Plan reminders on the
// device from them; the API reads them before a remote push.

const { notificationSettings } = schema;

/** The User's settings, or the defaults when they never changed any. */
export async function loadNotificationSettings(
  db: Db,
  userId: string,
): Promise<NotificationSettings> {
  const [row] = await db
    .select()
    .from(notificationSettings)
    .where(eq(notificationSettings.userId, userId));
  if (!row) return DEFAULT_NOTIFICATION_SETTINGS;
  const { userId: _, updatedAt: __, ...settings } = row;
  return settings;
}

/** Whether the User wants notifications of `type`. */
export async function wantsNotification(
  db: Db,
  userId: string,
  type: NotificationType,
): Promise<boolean> {
  return (await loadNotificationSettings(db, userId))[type];
}

/** `GET /notification-settings` and `PUT /notification-settings` (all settings at once). */
export function notificationSettingsRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const settings = await loadNotificationSettings(requireDb(db), c.var.caller.userId);
      return c.json(settings, 200);
    })
    .put("/", zValidator("json", notificationSettingsSchema), async (c) => {
      const settings = c.req.valid("json");
      const { userId } = c.var.caller;
      await requireDb(db)
        .insert(notificationSettings)
        .values({ userId, ...settings })
        .onConflictDoUpdate({
          target: notificationSettings.userId,
          set: { ...settings, updatedAt: sql`now()` },
        });
      return c.json(settings, 200);
    });
}
