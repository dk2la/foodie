import { msLeft, type StepTimers, timerList } from "./step-timers";

/** One Step Timer as the Live Activity shows it: a native countdown from `from` to `to` (epoch ms). */
export type ActivityTimer = {
  id: string;
  title: string;
  step: string;
  from: number;
  to: number;
  /** Shown frozen at `to - from`. */
  paused: boolean;
};

/**
 * What the Step Timers Live Activity shows. Plain JSON: the layout runs in the widget extension,
 * which has no i18n, so every text arrives already translated.
 */
export type TimerActivityProps = {
  timers: ActivityTimer[];
  /** "+2 more" when more timers run than fit, otherwise null. */
  more: string | null;
  pausedLabel: string;
  timeUpLabel: string;
};

export type ActivityLabels = {
  step: (stepNumber: number) => string;
  more: (count: number) => string;
  paused: string;
  timeUp: string;
};

/** The Live Activity's lock screen banner fits about three rows. */
const MAX_SHOWN = 3;

/**
 * The Live Activity for the Step Timers at `now`: running and paused timers, the one ending
 * soonest first. `staleAt` is when the last running timer ends, so the activity can say time's up
 * without the app. Null when no timer is running or paused (the activity should end).
 */
export function liveActivityContent(
  timers: StepTimers,
  now: number,
  labels: ActivityLabels,
): { content: TimerActivityProps; staleAt?: number } | null {
  const live = timerList(timers, now).filter(([, t]) => msLeft(t, now) > 0);
  if (live.length === 0) return null;
  const running = live.flatMap(([, t]) => (t.state === "running" ? [t.endsAt] : []));
  const content: TimerActivityProps = {
    timers: live.slice(0, MAX_SHOWN).map(([id, t]) => ({
      id,
      title: t.recipeTitle,
      step: labels.step(t.stepNumber),
      from: now,
      to: now + msLeft(t, now),
      paused: t.state === "paused",
    })),
    more: live.length > MAX_SHOWN ? labels.more(live.length - MAX_SHOWN) : null,
    pausedLabel: labels.paused,
    timeUpLabel: labels.timeUp,
  };
  return running.length > 0 ? { content, staleAt: Math.max(...running) } : { content };
}

/**
 * How the Live Activity ends once nothing runs: saying time's up if a timer finished (it stays
 * on the lock screen a while), or going away at once if the timers were cancelled.
 */
export function liveActivityEnd(timers: StepTimers, now: number): "timeUp" | "dismiss" {
  return Object.values(timers).some((t) => t.state === "running" && t.endsAt <= now)
    ? "timeUp"
    : "dismiss";
}
