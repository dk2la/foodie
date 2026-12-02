import { describe, expect, it } from "vitest";
import type { StateStorage } from "zustand/middleware";
import { msLeft, type StepTimers } from "./step-timers";
import { createTimerStore } from "./timer-store";

function left(timers: StepTimers, stepId: string, now: number) {
  const timer = timers[stepId];
  return timer ? msLeft(timer, now) : null;
}

function memoryStorage(): StateStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const label = { recipeId: "r1", recipeTitle: "Fried onions", stepNumber: 1 };

describe("timer store", () => {
  it("keeps running timers across an app restart", () => {
    const storage = memoryStorage();
    let now = 0;
    const before = createTimerStore(storage, () => now);
    before.getState().start("s1", label, 600);
    before.getState().start("s2", { ...label, stepNumber: 2 }, 60);
    before.getState().pause("s2");

    now = 120_000;
    const after = createTimerStore(storage, () => now);
    const { timers } = after.getState();
    expect(left(timers, "s1", now)).toBe(480_000);
    expect(timers.s2).toMatchObject({ state: "paused", leftMs: 60_000 });
  });

  it("forgets a cancelled timer after a restart", () => {
    const storage = memoryStorage();
    const before = createTimerStore(storage, () => 0);
    before.getState().start("s1", label, 600);
    before.getState().cancel("s1");
    expect(createTimerStore(storage, () => 0).getState().timers).toEqual({});
  });

  it("clears every timer, also after a restart", () => {
    const storage = memoryStorage();
    const before = createTimerStore(storage, () => 0);
    before.getState().start("s1", label, 600);
    before.getState().start("s2", { ...label, stepNumber: 2 }, 60);
    before.getState().clear();
    expect(before.getState().timers).toEqual({});
    expect(createTimerStore(storage, () => 0).getState().timers).toEqual({});
  });

  it("tells subscribers when timers change", () => {
    const store = createTimerStore(memoryStorage(), () => 0);
    const seen: string[][] = [];
    store.subscribe((s) => seen.push(Object.keys(s.timers)));
    store.getState().start("s1", label, 60);
    store.getState().resume("s1");
    store.getState().cancel("s1");
    expect(seen).toEqual([["s1"], []]);
  });
});
