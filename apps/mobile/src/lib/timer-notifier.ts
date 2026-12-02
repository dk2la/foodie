import * as Notifications from "expo-notifications";
import { Alert, Platform } from "react-native";
import i18n from "@/i18n";
import { registerForPush } from "./push-notifier";
import { NO_TIMERS, type StepTimers } from "./step-timers";
import { storage } from "./storage";
import {
  notificationChanges,
  shouldExplainNotifications,
  type TimerNotification,
} from "./timer-notifications";
import { showOngoingTimers } from "./timer-ongoing-notifier";
import { timerStore } from "./timers";

const CHANNEL_ID = "step-timers";
const EXPLAINED_KEY = "timerNotificationsExplained";

async function schedule(n: TimerNotification) {
  await Notifications.scheduleNotificationAsync({
    identifier: n.stepId,
    content: {
      title: n.recipeTitle,
      body: i18n.t("timerNotification.body", { number: n.stepNumber }),
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: n.endsAt,
      channelId: CHANNEL_ID,
    },
  });
}

/** Brings scheduled notifications in line with the timers; failures never touch the timers. */
async function apply(before: StepTimers, after: StepTimers) {
  const changes = notificationChanges(before, after, Date.now());
  await Promise.allSettled([
    ...changes.cancel.map((id) => Notifications.cancelScheduledNotificationAsync(id)),
    ...changes.schedule.map(schedule),
  ]);
}

/**
 * Keeps a local notification scheduled at the end of every running Step Timer, by following the
 * timer store. Called once at launch; asks for nothing (permission is asked in context).
 */
export function followTimersWithNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === "android") {
    void Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: i18n.t("timerNotification.channel"),
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 500, 300, 500],
    });
  }
  // Timers restored from storage: make sure their notifications exist.
  void apply(NO_TIMERS, timerStore.getState().timers);
  return timerStore.subscribe((state, previous) => void apply(previous.timers, state.timers));
}

/**
 * Asks for notification permission in context, the first time a Step Timer starts: a short
 * explanation first, then the system prompt. Denying it only means no notifications; timers
 * keep working in the app.
 */
export async function askForTimerNotifications() {
  const explained = storage.getBoolean(EXPLAINED_KEY) === true;
  if (explained) return;
  const permission = await Notifications.getPermissionsAsync();
  if (!shouldExplainNotifications(permission, explained)) return;
  storage.set(EXPLAINED_KEY, true);
  Alert.alert(i18n.t("timerNotification.askTitle"), i18n.t("timerNotification.askMessage"), [
    { text: i18n.t("timerNotification.notNow"), style: "cancel" },
    {
      text: i18n.t("timerNotification.allow"),
      onPress: async () => {
        const answer = await Notifications.requestPermissionsAsync();
        // Timers started before the answer were shown and scheduled without permission: again.
        if (!answer.granted) return;
        void registerForPush();
        showOngoingTimers();
        await apply(NO_TIMERS, timerStore.getState().timers);
      },
    },
  ]);
}
