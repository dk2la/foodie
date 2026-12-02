import type { StepTimerLabel, StepTimers } from "./step-timers";

/** A Step Timer's end notification, identified by the Step id. */
export type TimerNotification = Omit<StepTimerLabel, "recipeId"> & {
  stepId: string;
  endsAt: number;
};

/**
 * What to schedule and cancel so the end notifications match the Step Timers after a change.
 * Scheduling again under the same Step id replaces the old notification, so a restarted or
 * resumed timer is only scheduled, not cancelled first.
 */
export function notificationChanges(
  before: StepTimers,
  after: StepTimers,
  now: number,
): { schedule: TimerNotification[]; cancel: string[] } {
  const schedule: TimerNotification[] = [];
  for (const [stepId, timer] of Object.entries(after)) {
    const was = before[stepId];
    if (timer.state !== "running" || timer.endsAt <= now) continue;
    if (was?.state === "running" && was.endsAt === timer.endsAt) continue;
    const { recipeTitle, stepNumber, endsAt } = timer;
    schedule.push({ stepId, endsAt, recipeTitle, stepNumber });
  }
  const cancel = Object.entries(before)
    .filter(([stepId, was]) => was.state === "running" && after[stepId]?.state !== "running")
    .map(([stepId]) => stepId);
  return { schedule, cancel };
}

/**
 * Whether to explain timer notifications before the system prompt: only the first time a timer
 * starts, and only if the system would still show its prompt.
 */
export function shouldExplainNotifications(
  permission: { granted: boolean; canAskAgain: boolean },
  explainedBefore: boolean,
): boolean {
  return !explainedBefore && !permission.granted && permission.canAskAgain;
}
