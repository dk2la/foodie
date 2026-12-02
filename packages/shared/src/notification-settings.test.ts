import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  formatReminderTime,
  mealReminderTime,
  notificationSettingsSchema,
  shiftedReminderTime,
} from "./notification-settings.js";

const slotId = "6f1c1e1e-1111-4111-8111-111111111111";

describe("Notification settings", () => {
  it("defaults: timers, plan starts tomorrow and imports on; meal and weekly reminders off", () => {
    const d = DEFAULT_NOTIFICATION_SETTINGS;
    expect([d.stepTimer, d.planStartsTomorrow, d.importReady]).toEqual([true, true, true]);
    expect([d.mealReminder, d.nextWeekPlan]).toEqual([false, false]);
    expect(notificationSettingsSchema.parse(d)).toEqual(d);
  });

  it("refuses reminder times in quiet hours or off the 15-minute step", () => {
    const at = (planStartsTomorrowAt: number) =>
      notificationSettingsSchema.safeParse({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        planStartsTomorrowAt,
      }).success;
    expect(at(6 * 60)).toBe(true);
    expect(at(22 * 60)).toBe(true);
    expect(at(5 * 60 + 45)).toBe(false);
    expect(at(22 * 60 + 15)).toBe(false);
    expect(at(18 * 60 + 10)).toBe(false);
  });

  it("takes a Meal Slot's own time, else one that suits its default name", () => {
    const settings = { mealTimes: { [slotId]: 7 * 60 + 30 } };
    expect(mealReminderTime(settings, { id: slotId, defaultName: "breakfast" })).toBe(450);
    expect(mealReminderTime({ mealTimes: {} }, { id: slotId, defaultName: "dinner" })).toBe(1140);
    expect(mealReminderTime({ mealTimes: {} }, { id: slotId, defaultName: null })).toBe(720);
  });

  it("shifts a time by steps within reminder hours and formats it", () => {
    expect(shiftedReminderTime(18 * 60, 1)).toBe(18 * 60 + 15);
    expect(shiftedReminderTime(6 * 60, -1)).toBe(6 * 60);
    expect(shiftedReminderTime(22 * 60, 1)).toBe(22 * 60);
    expect(formatReminderTime(7 * 60 + 5)).toBe("07:05");
  });
});
