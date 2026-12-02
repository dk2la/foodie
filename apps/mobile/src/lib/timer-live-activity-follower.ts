import type { LiveActivity } from "expo-widgets";
import { AppState } from "react-native";
import i18n from "@/i18n";
import type { StepTimers } from "./step-timers";
import { timerActivity } from "./timer-activity-layout";
import {
  type ActivityLabels,
  liveActivityContent,
  liveActivityEnd,
  type TimerActivityProps,
} from "./timer-live-activity";
import { timerStore } from "./timers";

const labels = (): ActivityLabels => ({
  step: (number) => i18n.t("timerActivity.step", { number }),
  more: (count) => i18n.t("timerActivity.more", { count }),
  paused: i18n.t("timerActivity.paused"),
  timeUp: i18n.t("timerActivity.timeUp"),
});

/** Ends every Step Timer Live Activity at once, e.g. after the account is deleted. iOS only. */
export async function endLiveActivities() {
  try {
    const activities = timerActivity?.getInstances() ?? [];
    await Promise.allSettled(activities.map((a) => a.end("immediate")));
  } catch {}
}

/**
 * Keeps one Live Activity showing the running Step Timers, by following the timer store (like
 * the end notifications, ADR 0032). iOS only: elsewhere, or when the user turned Live Activities
 * off, it does nothing. Failures never touch the timers. Called once at launch.
 */
export function followTimersWithLiveActivity(): () => void {
  if (!timerActivity) return () => {};
  const factory = timerActivity;

  // An activity left from before a restart is taken over; any extra one is ended.
  let activity: LiveActivity<TimerActivityProps> | null = null;
  let shown = "";
  try {
    const [kept, ...extra] = factory.getInstances();
    activity = kept ?? null;
    for (const a of extra) void a.end("immediate").catch(() => {});
  } catch {}

  // Changes are applied one at a time, always to the latest timers.
  let queue = Promise.resolve();
  let nextEnd: ReturnType<typeof setTimeout> | undefined;

  async function sync() {
    const timers = timerStore.getState().timers;
    const now = Date.now();
    const next = liveActivityContent(timers, now, labels());
    try {
      if (!next) {
        if (activity) {
          const ending = activity;
          activity = null;
          shown = "";
          if (liveActivityEnd(timers, now) === "timeUp") {
            // Stays on the lock screen a while (system default), saying time's up.
            const { paused, timeUp } = labels();
            await ending.end("default", {
              timers: [],
              more: null,
              pausedLabel: paused,
              timeUpLabel: timeUp,
            });
          } else {
            await ending.end("immediate");
          }
        }
        return;
      }
      const json = JSON.stringify(next.content);
      const staleDate = next.staleAt ? new Date(next.staleAt) : undefined;
      if (activity && json === shown) return;
      if (activity) {
        try {
          await activity.update(next.content, staleDate);
        } catch {
          // The user dismissed it: start a new one.
          activity = factory.start(next.content, undefined, staleDate);
        }
      } else {
        activity = factory.start(next.content, undefined, staleDate);
      }
      shown = json;
    } catch {
      // Live Activities turned off or not supported: timers work without them.
    } finally {
      scheduleNextEnd(timers, now);
    }
  }

  /** While the app runs, update again when a timer ends, so the finished one leaves the list. */
  function scheduleNextEnd(timers: StepTimers, now: number) {
    clearTimeout(nextEnd);
    const ends = Object.values(timers).flatMap((t) =>
      t.state === "running" && t.endsAt > now ? [t.endsAt] : [],
    );
    if (ends.length > 0) nextEnd = setTimeout(request, Math.min(...ends) - now + 100);
  }

  function request() {
    queue = queue.then(sync);
  }

  request();
  const unsubscribe = timerStore.subscribe((state, previous) => {
    if (state.timers !== previous.timers) request();
  });
  // Timers may have ended while the app was in the background.
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") request();
  });
  return () => {
    unsubscribe();
    appState.remove();
    clearTimeout(nextEnd);
  };
}
