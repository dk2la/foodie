import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import {
  cancelTimer,
  NO_TIMERS,
  pauseTimer,
  restoreTimers,
  resumeTimer,
  type StepTimerLabel,
  type StepTimers,
  startTimer,
} from "./step-timers";

export type TimerState = {
  timers: StepTimers;
  start: (stepId: string, label: StepTimerLabel, seconds: number) => void;
  pause: (stepId: string) => void;
  resume: (stepId: string) => void;
  /** Cancels a timer, or dismisses one whose time is up. */
  cancel: (stepId: string) => void;
  /** Drops every timer, e.g. after the account is deleted. */
  clear: () => void;
};

/**
 * The app-wide Step Timers, saved on every change so they survive a restart.
 * Anything else that follows the timers (notifications, Live Activity) subscribes to the store.
 * Actions that change nothing keep the same `timers` object, so subscribers can skip them.
 */
export function createTimerStore(storage: StateStorage, now: () => number = Date.now) {
  return createStore<TimerState>()(
    persist(
      (set) => {
        const update = (change: (timers: StepTimers) => StepTimers) =>
          set((s) => {
            const timers = change(s.timers);
            return timers === s.timers ? s : { timers };
          });
        return {
          timers: NO_TIMERS,
          start: (stepId, label, seconds) =>
            update((t) => startTimer(t, stepId, label, seconds, now())),
          pause: (stepId) => update((t) => pauseTimer(t, stepId, now())),
          resume: (stepId) => update((t) => resumeTimer(t, stepId, now())),
          cancel: (stepId) => update((t) => cancelTimer(t, stepId)),
          clear: () => update(() => NO_TIMERS),
        };
      },
      {
        name: "step-timers",
        storage: createJSONStorage(() => storage),
        partialize: (s) => ({ timers: s.timers }),
        merge: (saved, current) => ({
          ...current,
          timers: restoreTimers((saved as { timers?: unknown } | undefined)?.timers, now()),
        }),
      },
    ),
  );
}
