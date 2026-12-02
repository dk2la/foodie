import { type StepTimerLabel, type StepTimers, timerList } from "./step-timers";

/** A running Step Timer in the Android ongoing notification, identified by the Step id. */
export type OngoingTimer = StepTimerLabel & { stepId: string; endsAt: number };

/**
 * What to show and hide so the ongoing notifications match the running Step Timers after a
 * change. Each running timer has its own notification counting down to `endsAt` by itself;
 * showing one again under the same Step id replaces it. Paused timers are not shown.
 */
export function ongoingChanges(
  before: StepTimers,
  after: StepTimers,
  now: number,
): { show: OngoingTimer[]; hide: string[] } {
  const show: OngoingTimer[] = [];
  for (const [stepId, timer] of timerList(after, now)) {
    const was = before[stepId];
    if (timer.state !== "running" || timer.endsAt <= now) continue;
    if (was?.state === "running" && was.endsAt === timer.endsAt) continue;
    const { recipeId, recipeTitle, stepNumber, endsAt } = timer;
    show.push({ stepId, recipeId, recipeTitle, stepNumber, endsAt });
  }
  const hide = Object.entries(before)
    .filter(([stepId, was]) => was.state === "running" && after[stepId]?.state !== "running")
    .map(([stepId]) => stepId);
  return { show, hide };
}

/** Where a tap on the notification leads: Cooking Mode for the timer's Recipe (a deep link path). */
export function cookingModePath(recipeId: string): string {
  return `recipes/cook/${encodeURIComponent(recipeId)}`;
}
