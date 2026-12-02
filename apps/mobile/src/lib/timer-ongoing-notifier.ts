import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import i18n from "@/i18n";
import OngoingTimerNotification from "../../modules/ongoing-timer-notification";
import { NO_TIMERS, type StepTimers } from "./step-timers";
import { cookingModePath, ongoingChanges } from "./timer-ongoing";
import { timerStore } from "./timers";

// Low importance: shown in the status bar and shade without sound; the end notification alerts.
const CHANNEL_ID = "step-timers-running";

function apply(before: StepTimers, after: StepTimers) {
  const native = OngoingTimerNotification;
  if (!native) return;
  const changes = ongoingChanges(before, after, Date.now());
  try {
    for (const stepId of changes.hide) native.hide(stepId);
    for (const t of changes.show) {
      native.show(
        t.stepId,
        t.recipeTitle,
        i18n.t("timerNotification.running", { number: t.stepNumber }),
        t.endsAt,
        Linking.createURL(cookingModePath(t.recipeId)),
        CHANNEL_ID,
      );
    }
  } catch {
    // The notification is extra; a failure never touches the timers.
  }
}

/** Shows every running Step Timer again from scratch, e.g. once notification permission is given. */
export function showOngoingTimers() {
  if (!OngoingTimerNotification) return;
  try {
    OngoingTimerNotification.hideAll();
  } catch {}
  apply(NO_TIMERS, timerStore.getState().timers);
}

/** Removes every ongoing Step Timer notification, e.g. after the account is deleted. */
export function hideOngoingTimers() {
  try {
    OngoingTimerNotification?.hideAll();
  } catch {}
}

/**
 * Android only: keeps one ongoing notification per running Step Timer, with a live countdown,
 * by following the timer store (ADR 0042). Called once at launch; a no-op on iOS.
 */
export function followTimersWithOngoingNotification(): () => void {
  if (Platform.OS !== "android" || !OngoingTimerNotification) return () => {};
  let unsubscribe = () => {};
  let stopped = false;
  void Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: i18n.t("timerNotification.runningChannel"),
    importance: Notifications.AndroidImportance.LOW,
    showBadge: false,
  })
    .catch(() => {})
    .then(() => {
      if (stopped) return;
      // Timers restored from storage: show them, and drop notifications left from a past run.
      showOngoingTimers();
      unsubscribe = timerStore.subscribe((state, previous) => apply(previous.timers, state.timers));
    });
  return () => {
    stopped = true;
    unsubscribe();
  };
}
