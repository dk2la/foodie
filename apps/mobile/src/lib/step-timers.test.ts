import { describe, expect, it } from "vitest";
import { NO_TIMERS, secondsLeft, startTimer, stopTimer } from "./step-timers";

describe("Step Timers", () => {
  it("a Step whose timer was not started has nothing to count", () => {
    expect(secondsLeft(NO_TIMERS, "s1", 1_000)).toBeNull();
  });

  it("counts down from the start", () => {
    const timers = startTimer(NO_TIMERS, "s1", 90, 1_000);
    expect(secondsLeft(timers, "s1", 1_000)).toBe(90);
    expect(secondsLeft(timers, "s1", 31_000)).toBe(60);
  });

  it("goes negative once the time is up, so the caller can tell it is done", () => {
    const timers = startTimer(NO_TIMERS, "s1", 10, 0);
    expect(secondsLeft(timers, "s1", 12_000)).toBe(-2);
  });

  it("keeps timers of different Steps apart", () => {
    let timers = startTimer(NO_TIMERS, "s1", 60, 0);
    timers = startTimer(timers, "s2", 30, 10_000);
    expect(secondsLeft(timers, "s1", 20_000)).toBe(40);
    expect(secondsLeft(timers, "s2", 20_000)).toBe(20);
  });

  it("stopping a timer resets that Step only", () => {
    let timers = startTimer(NO_TIMERS, "s1", 60, 0);
    timers = startTimer(timers, "s2", 30, 0);
    timers = stopTimer(timers, "s1");
    expect(secondsLeft(timers, "s1", 0)).toBeNull();
    expect(secondsLeft(timers, "s2", 0)).toBe(30);
  });
});
