import { useStore } from "zustand";
import { storage } from "./storage";
import { createTimerStore, type TimerState } from "./timer-store";

/** The app's one set of Step Timers, kept on the device and shared by every screen. */
export const timerStore = createTimerStore({
  getItem: (key) => storage.getString(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => void storage.remove(key),
});

export function useTimers<T>(select: (state: TimerState) => T): T {
  return useStore(timerStore, select);
}
