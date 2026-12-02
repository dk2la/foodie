import { z } from "zod";
import type { MealSlot } from "./meal-plan.js";

// Notification settings (ADR 0060): one switch per notification type, plus the local times of the
// reminders. Kept on the server for the User and cached on the device.

/** Reminder times are minutes after local midnight, in steps of this many minutes. */
export const REMINDER_STEP_MINUTES = 15;

/**
 * Quiet hours: no reminder is set before `from` or after `to` (local time), so nothing the app
 * schedules wakes anyone up. Step Timers and AI Imports notify when the user's own action ends.
 */
export const REMINDER_HOURS = { from: 6 * 60, to: 22 * 60 } as const;

/** A reminder time: minutes after local midnight, outside quiet hours, on a step. */
export const reminderTimeSchema = z
  .number()
  .int()
  .min(REMINDER_HOURS.from)
  .max(REMINDER_HOURS.to)
  .refine((m) => m % REMINDER_STEP_MINUTES === 0, "must be on a 15-minute step");

/** Most Meal Slots a Household can name a reminder time for. */
const MEAL_TIMES_MAX = 30;

export const notificationSettingsSchema = z.object({
  /** A Step Timer ended (local, ADR 0032). */
  stepTimer: z.boolean(),
  /** "Your Meal Plan starts tomorrow — is your shopping list ready?", the evening before. */
  planStartsTomorrow: z.boolean(),
  planStartsTomorrowAt: reminderTimeSchema,
  /** An AI Import is ready or failed (remote push, ADR 0057). */
  importReady: z.boolean(),
  /** A reminder on each day for each Meal Slot that has Planned Meals. */
  mealReminder: z.boolean(),
  /** Reminder time per Meal Slot id; a Meal Slot not listed uses `defaultMealTime`. */
  mealTimes: z
    .record(z.uuid(), reminderTimeSchema)
    .refine((times) => Object.keys(times).length <= MEAL_TIMES_MAX, "too many Meal Slots"),
  /** "Next week's Meal Plan isn't set up yet", on Sunday. */
  nextWeekPlan: z.boolean(),
  nextWeekPlanAt: reminderTimeSchema,
});
export type NotificationSettings = z.output<typeof notificationSettingsSchema>;

/** A notification type the User can turn on or off. */
export type NotificationType = keyof Pick<
  NotificationSettings,
  "stepTimer" | "planStartsTomorrow" | "importReady" | "mealReminder" | "nextWeekPlan"
>;

/** What a User has before changing anything (PRD: Notifications). */
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  stepTimer: true,
  planStartsTomorrow: true,
  planStartsTomorrowAt: 18 * 60,
  importReady: true,
  mealReminder: false,
  mealTimes: {},
  nextWeekPlan: false,
  nextWeekPlanAt: 18 * 60,
};

const DEFAULT_MEAL_TIMES: Record<NonNullable<MealSlot["defaultName"]>, number> = {
  breakfast: 8 * 60,
  lunch: 13 * 60,
  dinner: 19 * 60,
  snack: 16 * 60,
};

/** A Meal Slot's reminder time: the one the User set, else one that suits its default name. */
export function mealReminderTime(
  settings: Pick<NotificationSettings, "mealTimes">,
  slot: Pick<MealSlot, "id" | "defaultName">,
): number {
  return (
    settings.mealTimes[slot.id] ??
    (slot.defaultName ? DEFAULT_MEAL_TIMES[slot.defaultName] : 12 * 60)
  );
}

/** A reminder time moved `by` steps (-1 earlier, 1 later), kept within reminder hours. */
export function shiftedReminderTime(minute: number, by: number): number {
  const next = minute + by * REMINDER_STEP_MINUTES;
  return Math.min(Math.max(next, REMINDER_HOURS.from), REMINDER_HOURS.to);
}

/** "HH:MM" for a minute of the day. */
export function formatReminderTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
