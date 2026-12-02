import { describe, expect, it } from "vitest";
import { NO_TIMERS, pauseTimer, type StepTimers, startTimer } from "./step-timers";
import { type ActivityLabels, liveActivityContent, liveActivityEnd } from "./timer-live-activity";

const labels: ActivityLabels = {
  step: (n) => `Step ${n}`,
  more: (n) => `+${n} more`,
  paused: "Paused",
  timeUp: "Time's up",
};

const soup = { recipeId: "r1", recipeTitle: "Soup", stepNumber: 2 };
const cake = { recipeId: "r2", recipeTitle: "Cake", stepNumber: 5 };

function timersAt(now: number, ...starts: [string, typeof soup, number][]): StepTimers {
  return starts.reduce((t, [id, label, s]) => startTimer(t, id, label, s, now), NO_TIMERS);
}

describe("liveActivityContent", () => {
  it("is null without timers", () => {
    expect(liveActivityContent(NO_TIMERS, 0, labels)).toBeNull();
  });

  it("shows a running timer as a countdown to its end, stale once it ends", () => {
    const timers = timersAt(1_000, ["s1", soup, 60]);
    expect(liveActivityContent(timers, 11_000, labels)).toEqual({
      content: {
        timers: [
          {
            id: "s1",
            title: "Soup",
            step: "Step 2",
            from: 11_000,
            to: 61_000,
            paused: false,
          },
        ],
        more: null,
        pausedLabel: "Paused",
        timeUpLabel: "Time's up",
      },
      staleAt: 61_000,
    });
  });

  it("lists several timers, soonest first, and counts the ones that do not fit", () => {
    const timers = timersAt(
      0,
      ["a", soup, 300],
      ["b", cake, 60],
      ["c", soup, 120],
      ["d", cake, 600],
      ["e", soup, 900],
    );
    const result = liveActivityContent(timers, 0, labels);
    expect(result?.content.timers.map((t) => t.id)).toEqual(["b", "c", "a"]);
    expect(result?.content.more).toBe("+2 more");
    expect(result?.staleAt).toBe(900_000);
  });

  it("shows a paused timer frozen at the time it has left, after running ones", () => {
    const timers = pauseTimer(timersAt(0, ["a", soup, 60], ["b", cake, 600]), "a", 20_000);
    const result = liveActivityContent(timers, 30_000, labels);
    expect(result?.content.timers).toEqual([
      expect.objectContaining({ id: "b", paused: false, from: 30_000, to: 600_000 }),
      expect.objectContaining({ id: "a", paused: true, from: 30_000, to: 70_000 }),
    ]);
  });

  it("is never stale while only paused timers are left", () => {
    const timers = pauseTimer(timersAt(0, ["a", soup, 60]), "a", 10_000);
    expect(liveActivityContent(timers, 20_000, labels)?.staleAt).toBeUndefined();
  });

  it("leaves out timers whose time is up", () => {
    const timers = timersAt(0, ["a", soup, 60], ["b", cake, 600]);
    expect(liveActivityContent(timers, 60_000, labels)?.content.timers.map((t) => t.id)).toEqual([
      "b",
    ]);
    expect(liveActivityContent(timers, 600_000, labels)).toBeNull();
  });
});

describe("liveActivityEnd", () => {
  it("says time's up when a timer finished", () => {
    const timers = timersAt(0, ["a", soup, 60]);
    expect(liveActivityEnd(timers, 60_000)).toBe("timeUp");
  });

  it("just goes away when the timers were cancelled", () => {
    expect(liveActivityEnd(NO_TIMERS, 60_000)).toBe("dismiss");
  });
});
