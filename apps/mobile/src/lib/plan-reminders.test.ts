import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type MealPlan,
  type MealSlot,
  type NotificationSettings,
  type PlannedMeal,
  weekDates,
} from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { MAX_PLAN_REMINDERS, planReminders, reminderDate } from "./plan-reminders";

// Weeks start on Monday: 2026-12-07 and 2026-12-14 are Mondays.
const breakfast: MealSlot = {
  id: "s-breakfast",
  name: null,
  defaultName: "breakfast",
  position: 0,
};
const dinner: MealSlot = { id: "s-dinner", name: null, defaultName: "dinner", position: 2 };
const brunch: MealSlot = { id: "s-brunch", name: "Brunch", defaultName: null, position: 1 };
const SLOTS = [dinner, breakfast, brunch];

let nextId = 0;
function meal(date: string, slot: MealSlot, title: string, position = 0): PlannedMeal {
  nextId += 1;
  return {
    id: `m${nextId}`,
    date,
    mealSlotId: slot.id,
    position,
    servings: 2,
    recipe: {
      id: `r${nextId}`,
      title,
      servings: 2,
      totalMinutes: null,
      isCatalog: false,
      ingredients: [],
    },
  };
}

function week(start: string, plannedMeals: PlannedMeal[] = []) {
  const plan: MealPlan = { mealSlots: SLOTS, plannedMeals };
  return { start, plan };
}

const ALL_ON: NotificationSettings = {
  ...DEFAULT_NOTIFICATION_SETTINGS,
  mealReminder: true,
  nextWeekPlan: true,
};

/** Wednesday 2026-12-09, 10:00 local time. */
const NOW = { date: "2026-12-09", minute: 10 * 60 };

const summary = (r: ReturnType<typeof planReminders>) =>
  r.map((x) => `${x.type} ${x.date} ${x.minute}`);

describe("planReminders", () => {
  it("by default only says the Meal Plan starts tomorrow, the evening before the first planned day", () => {
    const weeks = [
      week("2026-12-07", [meal("2026-12-11", dinner, "Soup"), meal("2026-12-12", dinner, "Stew")]),
      week("2026-12-14", [meal("2026-12-16", breakfast, "Oats")]),
    ];

    expect(summary(planReminders(weeks, DEFAULT_NOTIFICATION_SETTINGS, NOW))).toEqual([
      "planStartsTomorrow 2026-12-10 1080",
      "planStartsTomorrow 2026-12-15 1080",
    ]);
  });

  it("says nothing before a planned day that follows another planned day, or today", () => {
    const weeks = [
      week("2026-12-07", [
        meal("2026-12-09", dinner, "Soup"),
        meal("2026-12-10", dinner, "Stew"),
        meal("2026-12-13", dinner, "Pie"),
      ]),
      week("2026-12-14", [meal("2026-12-14", dinner, "Rice")]),
    ];

    // 12-10 follows 12-09; 12-14 follows 12-13; the reminder for 12-09 was yesterday.
    expect(summary(planReminders(weeks, DEFAULT_NOTIFICATION_SETTINGS, NOW))).toEqual([
      "planStartsTomorrow 2026-12-12 1080",
    ]);
  });

  it("says it today only if the reminder time has not passed", () => {
    const weeks = [week("2026-12-07", [meal("2026-12-10", dinner, "Soup")])];

    expect(planReminders(weeks, DEFAULT_NOTIFICATION_SETTINGS, NOW)).toHaveLength(1);
    expect(
      planReminders(weeks, DEFAULT_NOTIFICATION_SETTINGS, { date: "2026-12-09", minute: 18 * 60 }),
    ).toEqual([]);
  });

  it("needs to know the day before: a day in a week the device hasn't loaded counts as unknown", () => {
    const weeks = [week("2026-12-14", [meal("2026-12-14", dinner, "Rice")])];

    expect(planReminders(weeks, DEFAULT_NOTIFICATION_SETTINGS, NOW)).toEqual([]);
  });

  it("reminds of each Meal Slot's Planned Meals at its time, only when meal reminders are on", () => {
    const settings = { ...ALL_ON, planStartsTomorrow: false, nextWeekPlan: false };
    const weeks = [
      week("2026-12-07", [
        meal("2026-12-09", breakfast, "Oats"),
        meal("2026-12-09", dinner, "Soup", 1),
        meal("2026-12-09", dinner, "Salad", 0),
        meal("2026-12-10", brunch, "Eggs"),
      ]),
    ];

    const got = planReminders(weeks, { ...settings, mealTimes: { [brunch.id]: 11 * 60 } }, NOW);

    // Breakfast at 08:00 today has passed.
    expect(got).toEqual([
      {
        id: "plan:meal:2026-12-09:s-dinner",
        type: "mealReminder",
        date: "2026-12-09",
        minute: 19 * 60,
        mealSlot: dinner,
        recipeTitles: ["Salad", "Soup"],
      },
      {
        id: "plan:meal:2026-12-10:s-brunch",
        type: "mealReminder",
        date: "2026-12-10",
        minute: 11 * 60,
        mealSlot: brunch,
        recipeTitles: ["Eggs"],
      },
    ]);
    expect(planReminders(weeks, { ...settings, mealReminder: false }, NOW)).toEqual([]);
  });

  it("says next week's Meal Plan isn't set up on Sunday, only when on and the whole week is known empty", () => {
    const settings = { ...ALL_ON, mealReminder: false };
    const empty = [week("2026-12-07"), week("2026-12-14")];
    const planned = [week("2026-12-07"), week("2026-12-14", [meal("2026-12-20", dinner, "Pie")])];

    expect(summary(planReminders(empty, settings, NOW))).toEqual(["nextWeekPlan 2026-12-13 1080"]);
    expect(summary(planReminders(planned, settings, NOW))).toEqual([
      "planStartsTomorrow 2026-12-19 1080",
    ]);
    expect(planReminders([week("2026-12-07")], settings, NOW)).toEqual([]);
    expect(planReminders(empty, { ...settings, nextWeekPlan: false }, NOW)).toEqual([]);
  });

  it("turns everything off with the settings", () => {
    const weeks = [week("2026-12-07", [meal("2026-12-11", dinner, "Soup")]), week("2026-12-14")];
    const off = { ...ALL_ON, planStartsTomorrow: false, mealReminder: false, nextWeekPlan: false };

    expect(planReminders(weeks, off, NOW)).toEqual([]);
  });

  it("keeps the soonest ones within the limit of scheduled notifications", () => {
    const fullWeek = (start: string) =>
      week(
        start,
        weekDates(start).flatMap((date) => [
          meal(date, breakfast, "A"),
          meal(date, brunch, "B"),
          meal(date, dinner, "C"),
        ]),
      );
    const weeks = [fullWeek("2026-12-07"), fullWeek("2026-12-14"), fullWeek("2026-12-21")];

    const got = planReminders(weeks, ALL_ON, NOW);

    expect(got).toHaveLength(MAX_PLAN_REMINDERS);
    expect(got[0]?.id).toBe("plan:meal:2026-12-09:s-brunch");
    expect(got.at(-1)?.date).toBe("2026-12-22");
  });
});

describe("reminderDate", () => {
  it("is the local time on that date", () => {
    const at = reminderDate("2026-12-10", 18 * 60 + 15);
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual(
      [2026, 11, 10, 18, 15],
    );
  });
});
