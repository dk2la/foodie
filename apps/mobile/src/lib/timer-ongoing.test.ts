import { describe, expect, it } from "vitest";
import { cancelTimer, NO_TIMERS, pauseTimer, resumeTimer, startTimer } from "./step-timers";
import { cookingModePath, ongoingChanges } from "./timer-ongoing";

const label = (stepNumber: number) => ({ recipeId: "r1", recipeTitle: "Fried onions", stepNumber });
const shown = (stepId: string, stepNumber: number, endsAt: number) => ({
  stepId,
  recipeId: "r1",
  recipeTitle: "Fried onions",
  stepNumber,
  endsAt,
});

describe("ongoing timer notification changes", () => {
  it("shows a started timer with its end time, so the countdown runs on its own", () => {
    const after = startTimer(NO_TIMERS, "s1", label(2), 60, 0);
    expect(ongoingChanges(NO_TIMERS, after, 0)).toEqual({
      show: [shown("s1", 2, 60_000)],
      hide: [],
    });
  });

  it("only shows the timer that changed when another starts", () => {
    const before = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    const after = startTimer(before, "s2", label(2), 30, 5_000);
    expect(ongoingChanges(before, after, 5_000)).toEqual({
      show: [shown("s2", 2, 35_000)],
      hide: [],
    });
  });

  it("hides a timer when it is paused or cancelled", () => {
    const before = startTimer(startTimer(NO_TIMERS, "s1", label(1), 60, 0), "s2", label(2), 60, 0);
    expect(ongoingChanges(before, pauseTimer(before, "s1", 10_000), 10_000)).toEqual({
      show: [],
      hide: ["s1"],
    });
    expect(ongoingChanges(before, cancelTimer(before, "s2"), 10_000)).toEqual({
      show: [],
      hide: ["s2"],
    });
  });

  it("shows a resumed or restarted timer again with its new end time", () => {
    const paused = pauseTimer(startTimer(NO_TIMERS, "s1", label(1), 60, 0), "s1", 10_000);
    expect(ongoingChanges(paused, resumeTimer(paused, "s1", 100_000), 100_000).show).toEqual([
      shown("s1", 1, 150_000),
    ]);
    const running = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    const restarted = startTimer(running, "s1", label(1), 60, 20_000);
    expect(ongoingChanges(running, restarted, 20_000)).toEqual({
      show: [shown("s1", 1, 80_000)],
      hide: [],
    });
  });

  it("does not show a timer whose time is up", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    expect(ongoingChanges(NO_TIMERS, timers, 60_000).show).toEqual([]);
  });

  it("lists timers restored at launch, the one ending soonest first", () => {
    const timers = startTimer(startTimer(NO_TIMERS, "s1", label(1), 90, 0), "s2", label(2), 30, 0);
    expect(ongoingChanges(NO_TIMERS, timers, 1_000).show).toEqual([
      shown("s2", 2, 30_000),
      shown("s1", 1, 90_000),
    ]);
  });
});

describe("tapping the ongoing notification", () => {
  it("opens Cooking Mode for the timer's Recipe", () => {
    expect(cookingModePath("r 1")).toBe("recipes/cook/r%201");
  });
});
