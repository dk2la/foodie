import { z } from "zod";

/** What a Step Timer is about, so it can be shown away from its Recipe (other screens, notifications). */
export type StepTimerLabel = {
  recipeId: string;
  recipeTitle: string;
  /** 1-based position of the Step in its Recipe. */
  stepNumber: number;
};

/**
 * One started Step Timer. Running timers keep their end time (epoch ms), not a countdown,
 * so they stay right while the app is in the background or closed.
 */
export type StepTimer = StepTimerLabel & {
  /** The Step's full duration. */
  seconds: number;
} & ({ state: "running"; endsAt: number } | { state: "paused"; leftMs: number });

/**
 * Started Step Timers, by Step id. Plain data so it can be kept in state, saved, or shown
 * elsewhere (notifications, Live Activity). Several run at once; a Step not in the map has
 * no timer started.
 */
export type StepTimers = Readonly<Record<string, StepTimer>>;

export const NO_TIMERS: StepTimers = {};

/** Starts (or restarts) the Step's timer for `seconds` from `now`. */
export function startTimer(
  timers: StepTimers,
  stepId: string,
  label: StepTimerLabel,
  seconds: number,
  now: number,
): StepTimers {
  return {
    ...timers,
    [stepId]: { ...label, seconds, state: "running", endsAt: now + seconds * 1000 },
  };
}

export function pauseTimer(timers: StepTimers, stepId: string, now: number): StepTimers {
  const timer = timers[stepId];
  if (timer?.state !== "running") return timers;
  const { endsAt: _, ...rest } = timer;
  return { ...timers, [stepId]: { ...rest, state: "paused", leftMs: timer.endsAt - now } };
}

export function resumeTimer(timers: StepTimers, stepId: string, now: number): StepTimers {
  const timer = timers[stepId];
  if (timer?.state !== "paused") return timers;
  const { leftMs: _, ...rest } = timer;
  return { ...timers, [stepId]: { ...rest, state: "running", endsAt: now + timer.leftMs } };
}

/** Cancels the Step's timer (also dismisses one whose time is up). */
export function cancelTimer(timers: StepTimers, stepId: string): StepTimers {
  const { [stepId]: _, ...rest } = timers;
  return rest;
}

/** Milliseconds left: zero or less once time is up. */
export function msLeft(timer: StepTimer, now: number): number {
  return timer.state === "running" ? timer.endsAt - now : timer.leftMs;
}

/** All timers, the one ending soonest first; paused ones after running ones. */
export function timerList(timers: StepTimers, now: number): [string, StepTimer][] {
  const rank = (t: StepTimer) => (t.state === "paused" ? 1 : 0);
  return Object.entries(timers).sort(
    ([, a], [, b]) => rank(a) - rank(b) || msLeft(a, now) - msLeft(b, now),
  );
}

/** A finished timer is kept on screen until dismissed, but not across days. */
const FORGET_FINISHED_AFTER_MS = 12 * 3600_000;

const timerSchema = z.intersection(
  z.object({
    recipeId: z.string(),
    recipeTitle: z.string(),
    stepNumber: z.number(),
    seconds: z.number(),
  }),
  z.discriminatedUnion("state", [
    z.object({ state: z.literal("running"), endsAt: z.number() }),
    z.object({ state: z.literal("paused"), leftMs: z.number() }),
  ]),
);

/** Step Timers read back from storage: anything malformed or long finished is dropped. */
export function restoreTimers(saved: unknown, now: number): StepTimers {
  if (typeof saved !== "object" || saved === null) return NO_TIMERS;
  const timers: Record<string, StepTimer> = {};
  for (const [stepId, value] of Object.entries(saved)) {
    const timer = timerSchema.safeParse(value);
    if (timer.success && msLeft(timer.data, now) > -FORGET_FINISHED_AFTER_MS) {
      timers[stepId] = timer.data;
    }
  }
  return timers;
}
