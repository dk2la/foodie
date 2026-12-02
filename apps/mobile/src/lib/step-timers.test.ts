import { describe, expect, it } from "vitest";
import {
  cancelTimer,
  msLeft,
  NO_TIMERS,
  pauseTimer,
  restoreTimers,
  resumeTimer,
  type StepTimerLabel,
  type StepTimers,
  startTimer,
  timerList,
} from "./step-timers";

const label = (stepNumber = 1): StepTimerLabel => ({
  recipeId: "r1",
  recipeTitle: "Fried onions",
  stepNumber,
});

function left(timers: StepTimers, stepId: string, now: number) {
  const timer = timers[stepId];
  return timer ? msLeft(timer, now) : null;
}

describe("Step Timers", () => {
  it("a Step whose timer was not started has no entry", () => {
    expect(NO_TIMERS.s1).toBeUndefined();
  });

  it("counts down from the start", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(), 90, 1_000);
    expect(left(timers, "s1", 1_000)).toBe(90_000);
    expect(left(timers, "s1", 31_000)).toBe(60_000);
  });

  it("goes negative once the time is up, so the caller can tell it is done", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(), 10, 0);
    expect(left(timers, "s1", 12_000)).toBe(-2_000);
  });

  it("runs timers of different Steps in parallel", () => {
    let timers = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    timers = startTimer(timers, "s2", label(2), 30, 10_000);
    expect(left(timers, "s1", 20_000)).toBe(40_000);
    expect(left(timers, "s2", 20_000)).toBe(20_000);
  });

  it("a paused timer keeps its time left until resumed", () => {
    let timers = startTimer(NO_TIMERS, "s1", label(), 60, 0);
    timers = pauseTimer(timers, "s1", 20_000);
    expect(left(timers, "s1", 500_000)).toBe(40_000);
    timers = resumeTimer(timers, "s1", 500_000);
    expect(left(timers, "s1", 510_000)).toBe(30_000);
  });

  it("pausing a paused or missing timer and resuming a running one change nothing", () => {
    let timers = startTimer(NO_TIMERS, "s1", label(), 60, 0);
    expect(resumeTimer(timers, "s1", 10_000)).toBe(timers);
    expect(pauseTimer(timers, "s9", 10_000)).toBe(timers);
    timers = pauseTimer(timers, "s1", 10_000);
    expect(pauseTimer(timers, "s1", 20_000)).toBe(timers);
  });

  it("cancelling a timer removes that Step only", () => {
    let timers = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    timers = startTimer(timers, "s2", label(2), 30, 0);
    timers = cancelTimer(timers, "s1");
    expect(timers.s1).toBeUndefined();
    expect(left(timers, "s2", 0)).toBe(30_000);
  });

  it("lists timers soonest first, paused ones last", () => {
    let timers = startTimer(NO_TIMERS, "long", label(1), 600, 0);
    timers = startTimer(timers, "short", label(2), 60, 0);
    timers = startTimer(timers, "held", label(3), 10, 0);
    timers = pauseTimer(timers, "held", 0);
    expect(timerList(timers, 0).map(([id]) => id)).toEqual(["short", "long", "held"]);
  });
});

describe("restoring saved Step Timers", () => {
  it("keeps running and paused timers as saved", () => {
    let timers = startTimer(NO_TIMERS, "s1", label(1), 60, 0);
    timers = startTimer(timers, "s2", label(2), 60, 0);
    timers = pauseTimer(timers, "s2", 10_000);
    const saved = JSON.parse(JSON.stringify(timers));
    expect(restoreTimers(saved, 30_000)).toEqual(timers);
  });

  it("keeps the real time left after the app was closed", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(), 600, 0);
    const restored = restoreTimers(JSON.parse(JSON.stringify(timers)), 120_000);
    expect(left(restored, "s1", 120_000)).toBe(480_000);
  });

  it("drops timers that ended long ago", () => {
    const timers = startTimer(NO_TIMERS, "s1", label(), 60, 0);
    expect(restoreTimers(timers, 60_000 + 13 * 3600_000)).toEqual(NO_TIMERS);
  });

  it("drops entries that are not timers", () => {
    expect(restoreTimers({ s1: { endsAt: "soon" }, s2: 5 }, 0)).toEqual(NO_TIMERS);
    expect(restoreTimers("junk", 0)).toEqual(NO_TIMERS);
  });
});
