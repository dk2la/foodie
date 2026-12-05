import { schema } from "@foodie/db";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

const slotId = "6f1c1e1e-1111-4111-8111-111111111111";

describe.skipIf(!testDatabaseUrl)("Notification settings (real Postgres)", () => {
  async function newUser() {
    const client = api.clientFor(await api.signInAsGuest());
    const userId = (await (await client.me.$get()).json()).user.id;
    return { client, userId };
  }

  it("answers the defaults until the User changes something", async () => {
    const { client } = await newUser();

    const res = await client["notification-settings"].$get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  });

  it("keeps what the User saved, and the latest save wins", async () => {
    const { client } = await newUser();
    const first = {
      ...DEFAULT_NOTIFICATION_SETTINGS,
      mealReminder: true,
      mealTimes: { [slotId]: 7 * 60 + 30 },
    };
    const second = { ...first, planStartsTomorrow: false, nextWeekPlan: true, nextWeekPlanAt: 600 };

    expect((await client["notification-settings"].$put({ json: first })).status).toBe(200);
    expect((await client["notification-settings"].$put({ json: second })).status).toBe(200);

    expect(await (await client["notification-settings"].$get()).json()).toEqual(second);
  });

  it("refuses a time in quiet hours, and callers without a session", async () => {
    const { client } = await newUser();
    const night = { ...DEFAULT_NOTIFICATION_SETTINGS, planStartsTomorrowAt: 23 * 60 };

    expect((await client["notification-settings"].$put({ json: night })).status).toBe(400);
    expect((await api.client["notification-settings"].$get()).status).toBe(401);
  });

  it("deletes the settings with the account", async () => {
    const { client, userId } = await newUser();
    await client["notification-settings"].$put({
      json: { ...DEFAULT_NOTIFICATION_SETTINGS, stepTimer: false },
    });

    expect((await client.me.$delete()).status).toBe(200);

    const rows = await api.db
      .select()
      .from(schema.notificationSettings)
      .where(eq(schema.notificationSettings.userId, userId));
    expect(rows).toEqual([]);
  });
});
