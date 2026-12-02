/**
 * Running Step Timers: when each started Step Timer ends (epoch ms), by Step id.
 * Plain data so it can be kept in state, saved, or shown elsewhere (notifications, Live Activity).
 * Several can run at once; a Step not in the map has its timer stopped.
 */
export type StepTimers = Readonly<Record<string, number>>;

export const NO_TIMERS: StepTimers = {};

/** Starts (or restarts) the Step's timer for `seconds` from `now`. */
export function startTimer(
  timers: StepTimers,
  stepId: string,
  seconds: number,
  now: number,
): StepTimers {
  return { ...timers, [stepId]: now + seconds * 1000 };
}

/** Stops the Step's timer and resets it to its full duration. */
export function stopTimer(timers: StepTimers, stepId: string): StepTimers {
  const { [stepId]: _, ...rest } = timers;
  return rest;
}

/** Seconds left on the Step's timer: null when it isn't running, zero or less once time is up. */
export function secondsLeft(timers: StepTimers, stepId: string, now: number): number | null {
  const endsAt = timers[stepId];
  return endsAt === undefined ? null : (endsAt - now) / 1000;
}
