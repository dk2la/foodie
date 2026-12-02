import { describe, expect, it } from "vitest";
import { cancelTimer, NO_TIMERS, pauseTimer, resumeTimer, startTimer } from "./step-timers";
import { notificationChanges, shouldExplainNotifications } from "./timer-notifications";

const label = (stepNumber: number) => ({ recipeId: "r1", recipeTitle: "Fried onions", stepNumber });

describe("timer notification changes", () => {
  it("schedules a notification at the end of a started timer, naming Recipe and Step", () => {
    const after = startTimer(NO_TIMERS, "s1", label(2), 60, 0);
    expect(notificationChanges(NO_TIMERS, after, 0)).toEqual({
      schedule: [{ stepId: "s1", endsAt: 60_000, recipeTitle: "Fried onions", stepNumber: 2 }],
      cancel: [],
    });
  });

  it("leaves other running timers alone when one starts", () => {
    const before = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    const after = startTimer(before, "s2", label(2), 30, 5_000);
    expect(notificationChanges(before, after, 5_000)).toEqual({
      schedule: [{ stepId: "s2", endsAt: 35_000, recipeTitle: "Fried onions", stepNumber: 2 }],
      cancel: [],
    });
  });

  it("cancels the notification when a timer is paused or cancelled", () => {
    const before = startTimer(startTimer(NO_TIMERS, "s1", label(1), 60, 0), "s2", label(2), 60, 0);
    const paused = pauseTimer(before, "s1", 10_000);
    expect(notificationChanges(before, paused, 10_000)).toEqual({ schedule: [], cancel: ["s1"] });
    expect(notificationChanges(before, cancelTimer(before, "s2"), 10_000)).toEqual({
      schedule: [],
      cancel: ["s2"],
    });
  });

  it("schedules again at the new end time when a timer is resumed or restarted", () => {
    const paused = pauseTimer(startTimer(NO_TIMERS, "s1", label(1), 60, 0), "s1", 10_000);
    const resumed = resumeTimer(paused, "s1", 100_000);
    expect(notificationChanges(paused, resumed, 100_000).schedule).toEqual([
      { stepId: "s1", endsAt: 150_000, recipeTitle: "Fried onions", stepNumber: 1 },
    ]);
    const running = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    const restarted = startTimer(running, "s1", label(1), 60, 20_000);
    expect(notificationChanges(running, restarted, 20_000)).toEqual({
      schedule: [{ stepId: "s1", endsAt: 80_000, recipeTitle: "Fried onions", stepNumber: 1 }],
      cancel: [],
    });
  });

  it("does not schedule a timer whose time is already up", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    expect(notificationChanges(NO_TIMERS, timers, 61_000).schedule).toEqual([]);
  });
});

describe("explaining notifications before asking", () => {
  it("explains once, the first time a timer starts, when the system can still ask", () => {
    const undecided = { granted: false, canAskAgain: true };
    expect(shouldExplainNotifications(undecided, false)).toBe(true);
    expect(shouldExplainNotifications(undecided, true)).toBe(false);
  });

  it("does not explain when already allowed or when the system will not ask again", () => {
    expect(shouldExplainNotifications({ granted: true, canAskAgain: true }, false)).toBe(false);
    expect(shouldExplainNotifications({ granted: false, canAskAgain: false }, false)).toBe(false);
  });
});
