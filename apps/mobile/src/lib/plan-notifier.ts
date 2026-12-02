import { addDays, type MealPlan, weekStart } from "@foodie/shared";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import i18n from "@/i18n";
import { mealPlanWeekQuery, mealSlotName } from "./meal-plan";
import { getNotificationSettings, subscribeNotificationSettings } from "./notification-settings";
import { queryClient } from "./offline";
import {
  localNow,
  PLAN_REMINDER_PREFIX,
  type PlanReminder,
  planReminders,
  reminderDate,
} from "./plan-reminders";
import { PLAN_ROUTE, SHOPPING_ROUTE } from "./push-notifications";

// Meal Plan reminders (ADR 0060) are local notifications: the device schedules them from the Meal
// Plan weeks it has cached (this week and the next two), so they work offline, need no server
// schedule, and fire at the device's local time. They are scheduled again whenever those weeks,
// the settings or the UI language change, and each time the app comes to the foreground.

const CHANNEL_ID = "reminders";
const WEEKS = 3;

function weekStarts(): string[] {
  const first = weekStart(localNow().date);
  return Array.from({ length: WEEKS }, (_, i) => addDays(first, i * 7));
}

function cachedWeeks() {
  return weekStarts().flatMap((start) => {
    const plan = queryClient.getQueryData<MealPlan>(
      mealPlanWeekQuery(start, i18n.language).queryKey,
    );
    return plan ? [{ start, plan }] : [];
  });
}

function content(r: PlanReminder): Notifications.NotificationContentInput {
  switch (r.type) {
    case "planStartsTomorrow":
      return {
        title: i18n.t("planReminder.startsTomorrowTitle"),
        body: i18n.t("planReminder.startsTomorrowBody"),
        data: { url: SHOPPING_ROUTE },
      };
    case "nextWeekPlan":
      return {
        title: i18n.t("planReminder.nextWeekTitle"),
        body: i18n.t("planReminder.nextWeekBody"),
        data: { url: PLAN_ROUTE },
      };
    case "mealReminder":
      return {
        title: mealSlotName(r.mealSlot, i18n.t),
        body: r.recipeTitles.join(", "),
        data: { url: PLAN_ROUTE },
      };
  }
}

/** Replaces the scheduled Meal Plan reminders with the ones due now; failures only log. */
async function reschedule() {
  try {
    const permission = await Notifications.getPermissionsAsync();
    const reminders = permission.granted
      ? planReminders(cachedWeeks(), getNotificationSettings(), localNow())
      : [];
    const wanted = new Set(reminders.map((r) => r.id));
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.allSettled([
      ...scheduled
        .map((n) => n.identifier)
        .filter((id) => id.startsWith(PLAN_REMINDER_PREFIX) && !wanted.has(id))
        .map((id) => Notifications.cancelScheduledNotificationAsync(id)),
      // Scheduling again under the same id replaces the old one.
      ...reminders.map((r) =>
        Notifications.scheduleNotificationAsync({
          identifier: r.id,
          content: { ...content(r), sound: true },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: reminderDate(r.date, r.minute),
            channelId: CHANNEL_ID,
          },
        }),
      ),
    ]);
  } catch (error) {
    console.warn("Scheduling Meal Plan reminders failed", error);
  }
}

let queued: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> = Promise.resolve();

/** Reschedules soon, once for a burst of changes, one run at a time. */
export function rescheduleReminders() {
  clearTimeout(queued);
  queued = setTimeout(() => {
    running = running.then(reschedule);
  }, 500);
}

/** Loads this week and the next two (kept if offline), which reschedules once they change. */
function refreshWeeks() {
  for (const start of weekStarts()) {
    void queryClient.prefetchQuery({
      ...mealPlanWeekQuery(start, i18n.language),
      staleTime: 60_000,
    });
  }
  rescheduleReminders();
}

/** Keeps the Meal Plan reminders scheduled for the signed-in User; mount once at the root. */
export function usePlanReminders(userId: string | undefined) {
  useEffect(() => {
    if (Platform.OS === "android") {
      void Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: i18n.t("planReminder.channel"),
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    refreshWeeks();
    const unsubscribeCache = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.query.queryKey[0] === "meal-plan") {
        rescheduleReminders();
      }
    });
    const unsubscribeSettings = subscribeNotificationSettings(rescheduleReminders);
    i18n.on("languageChanged", refreshWeeks);
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshWeeks();
    });
    return () => {
      unsubscribeCache();
      unsubscribeSettings();
      i18n.off("languageChanged", refreshWeeks);
      appState.remove();
    };
  }, [userId]);
}
