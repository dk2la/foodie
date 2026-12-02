import { describe, expect, it } from "vitest";
import { convertQuantity, roundForCooking } from "./units.js";

describe("roundForCooking", () => {
  it.each([
    [0, "g", 0],
    [0.1, "g", 0.5],
    [2.3, "g", 2.5],
    [7.7, "ml", 7.5],
    [37.4, "g", 37],
    [66.6667, "ml", 67],
    [233.33, "g", 235],
    [998, "g", 1000],
    [1234, "ml", 1230],
    [0.333, "kg", 0.35],
    [0.01, "l", 0.05],
    [1.666, "kg", 1.7],
    [0.1, "tsp", 0.25],
    [1.3333, "tsp", 1.25],
    [2.4, "tbsp", 2.5],
    [0.2, "pcs", 0.5],
    [1.3333, "pcs", 1.5],
    [2.6, "pcs", 2.5],
    [13.3, "pcs", 13],
  ] as const)("rounds %d %s to %d", (amount, unit, rounded) => {
    expect(roundForCooking({ amount, unit })).toEqual({ amount: rounded, unit });
  });
});

describe("convertQuantity", () => {
  it.each([
    [{ amount: 1.5, unit: "kg" }, "g", 1500],
    [{ amount: 250, unit: "g" }, "kg", 0.25],
    [{ amount: 2, unit: "l" }, "ml", 2000],
    [{ amount: 1, unit: "tbsp" }, "ml", 15],
    [{ amount: 1, unit: "tbsp" }, "tsp", 3],
    [{ amount: 10, unit: "ml" }, "tsp", 2],
    [{ amount: 3, unit: "pcs" }, "pcs", 3],
  ] as const)("converts %o to %s within the same dimension", (quantity, to, amount) => {
    expect(convertQuantity(quantity, to)).toEqual({ ok: true, quantity: { amount, unit: to } });
  });

  const onion = { pieceWeightG: 150 };
  const milk = { densityGPerMl: 1.03 };
  const egg = { pieceWeightG: 50, densityGPerMl: 1.04 };

  it.each([
    [{ amount: 2, unit: "pcs" }, "g", onion, 300],
    [{ amount: 300, unit: "g" }, "pcs", onion, 2],
    [{ amount: 1, unit: "pcs" }, "kg", onion, 0.15],
    [{ amount: 1, unit: "l" }, "g", milk, 1030],
    [{ amount: 515, unit: "g" }, "ml", milk, 500],
    [{ amount: 1.04, unit: "kg" }, "l", egg, 1],
    [{ amount: 1, unit: "pcs" }, "ml", { pieceWeightG: 52, densityGPerMl: 1.04 }, 50],
    [{ amount: 100, unit: "ml" }, "pcs", { pieceWeightG: 52, densityGPerMl: 1.04 }, 2],
  ] as const)("converts %o to %s using the Product's facts %o", (quantity, to, facts, amount) => {
    const result = convertQuantity(quantity, to, facts);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.quantity.unit).toBe(to);
      expect(result.quantity.amount).toBeCloseTo(amount, 9);
    }
  });

  it.each([
    [{ amount: 1, unit: "l" }, "g", {}, "missing-density"],
    [{ amount: 100, unit: "g" }, "tbsp", { pieceWeightG: 150 }, "missing-density"],
    [{ amount: 2, unit: "pcs" }, "g", {}, "missing-piece-weight"],
    [{ amount: 200, unit: "g" }, "pcs", { densityGPerMl: 1 }, "missing-piece-weight"],
    [{ amount: 1, unit: "pcs" }, "ml", { pieceWeightG: 50 }, "missing-density"],
    [{ amount: 1, unit: "tsp" }, "pcs", { densityGPerMl: 1 }, "missing-piece-weight"],
    [{ amount: 1, unit: "pcs" }, "g", { pieceWeightG: 0 }, "missing-piece-weight"],
  ] as const)("reports converting %o to %s with facts %o as %s", (quantity, to, facts, reason) => {
    expect(convertQuantity(quantity, to, facts)).toEqual({ ok: false, reason });
  });

  it("reports a missing fact when no Product facts are given at all", () => {
    expect(convertQuantity({ amount: 1, unit: "pcs" }, "g")).toEqual({
      ok: false,
      reason: "missing-piece-weight",
    });
  });
});
