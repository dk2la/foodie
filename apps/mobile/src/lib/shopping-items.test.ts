import type { Quantity, ShoppingListItem } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { customRange, quantityText, rangeOfDays } from "./shopping-items";

describe("rangeOfDays", () => {
  it.each([
    [1, "2026-12-30"],
    [2, "2026-12-31"],
    [3, "2027-01-01"],
    [7, "2027-01-05"],
  ])("%i days from 2026-12-30 end on %s", (days, to) => {
    expect(rangeOfDays("2026-12-30", days)).toEqual({ from: "2026-12-30", to });
  });
});

describe("customRange", () => {
  it.each([
    ["2026-12-02", "2026-12-09", "2026-12-09"],
    ["2026-12-02", "2026-12-02", "2026-12-02"],
    ["2026-12-02", "2026-11-30", "2026-12-02"],
    ["2026-12-01", "2027-03-01", "2027-01-31"],
  ])("from %s to %s ends on %s", (from, to, end) => {
    expect(customRange(from, to)).toEqual({ from, to: end });
  });
});

describe("quantityText", () => {
  const item = (fields: Partial<ShoppingListItem>): ShoppingListItem => ({
    id: "i",
    kind: "product",
    name: "Onion",
    productId: "p",
    quantity: null,
    approximate: false,
    pieces: null,
    ...fields,
  });
  const format = ({ amount, unit }: Quantity) => `${amount} ${unit}`;

  it.each<[string, Partial<ShoppingListItem>, string]>([
    ["no quantity", {}, ""],
    ["a plain total", { quantity: { amount: 200, unit: "g" } }, "200 g"],
    ["a rounded total", { quantity: { amount: 333.3333, unit: "g" } }, "335 g"],
    [
      "a converted total with pieces",
      { quantity: { amount: 350, unit: "g" }, approximate: true, pieces: 2.3333 },
      "~350 g, ≈2.5 pcs",
    ],
    ["kilograms from 1000 g", { quantity: { amount: 1520, unit: "g" } }, "1.5 kg"],
    ["litres from 1000 ml", { quantity: { amount: 2000, unit: "ml" } }, "2 l"],
    ["spoons as they are", { quantity: { amount: 2, unit: "tsp" } }, "2 tsp"],
  ])("shows %s", (_, fields, text) => {
    expect(quantityText(item(fields), format)).toBe(text);
  });
});
