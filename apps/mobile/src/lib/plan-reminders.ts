import {
  addDays,
  type MealPlan,
  type MealSlot,
  mealReminderTime,
  type NotificationSettings,
  weekDates,
} from "@foodie/shared";

// Meal Plan reminders (ADR 0063) are local notifications the device schedules from the Meal Plan
// weeks it has cached, at local times. Plain functions, so they run in tests.

/** A local notification about the Meal Plan, at `minute` after local midnight on `date`. */
export type PlanReminder = {
  /** Stable per reminder, so scheduling again replaces it. Starts with `PLAN_REMINDER_PREFIX`. */
  id: string;
  date: string;
  minute: number;
} & (
  | { type: "planStartsTomorrow" | "nextWeekPlan" }
  | { type: "mealReminder"; mealSlot: MealSlot; recipeTitles: string[] }
);

export const PLAN_REMINDER_PREFIX = "plan:";

/**
 * Most Meal Plan reminders scheduled at once: iOS keeps only 64 pending local notifications, and
 * Step Timers need some. The soonest are kept; the rest are scheduled on a later launch.
 */
export const MAX_PLAN_REMINDERS = 40;

/** A moment in local time: a date and minutes after midnight. */
export type LocalNow = { date: string; minute: number };

/**
 * The Meal Plan reminders due after `now`, soonest first, from the cached weeks (each starting
 * on its Monday `start`). A day in a week that isn't cached is unknown, so nothing is said that
 * depends on it.
 */
export function planReminders(
  weeks: { start: string; plan: MealPlan }[],
  settings: NotificationSettings,
  now: LocalNow,
): PlanReminder[] {
  const known = new Set(weeks.flatMap((w) => weekDates(w.start)));
  const meals = weeks.flatMap((w) => w.plan.plannedMeals);
  const planned = new Set(meals.map((m) => m.date));
  const slots = weeks[0]?.plan.mealSlots ?? [];
  const reminders: PlanReminder[] = [];

  if (settings.planStartsTomorrow) {
    for (const date of [...planned].sort()) {
      const dayBefore = addDays(date, -1);
      if (known.has(dayBefore) && !planned.has(dayBefore)) {
        const minute = settings.planStartsTomorrowAt;
        reminders.push({
          id: `${PLAN_REMINDER_PREFIX}start:${date}`,
          type: "planStartsTomorrow",
          date: dayBefore,
          minute,
        });
      }
    }
  }

  if (settings.nextWeekPlan) {
    for (const { start } of weeks) {
      const dates = weekDates(start);
      if (start <= now.date || dates.some((d) => planned.has(d))) continue;
      const minute = settings.nextWeekPlanAt;
      reminders.push({
        id: `${PLAN_REMINDER_PREFIX}week:${start}`,
        type: "nextWeekPlan",
        date: addDays(start, -1),
        minute,
      });
    }
  }

  if (settings.mealReminder) {
    for (const date of [...planned].sort()) {
      for (const mealSlot of [...slots].sort((a, b) => a.position - b.position)) {
        const inSlot = meals
          .filter((m) => m.date === date && m.mealSlotId === mealSlot.id)
          .sort((a, b) => a.position - b.position);
        if (inSlot.length === 0) continue;
        reminders.push({
          id: `${PLAN_REMINDER_PREFIX}meal:${date}:${mealSlot.id}`,
          type: "mealReminder",
          date,
          minute: mealReminderTime(settings, mealSlot),
          mealSlot,
          recipeTitles: inSlot.map((m) => m.recipe.title),
        });
      }
    }
  }

  return reminders
    .filter((r) => r.date > now.date || (r.date === now.date && r.minute > now.minute))
    .sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute)
    .slice(0, MAX_PLAN_REMINDERS);
}

/** The device's local time now. */
export function localNow(at: Date = new Date()): LocalNow {
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    minute: at.getHours() * 60 + at.getMinutes(),
  };
}

/** The moment `minute` after local midnight on `date`, in the device's time zone. */
export function reminderDate(date: string, minute: number): Date {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(y, m - 1, d, Math.floor(minute / 60), minute % 60);
}
