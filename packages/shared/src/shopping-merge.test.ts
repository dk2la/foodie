import { describe, expect, it } from "vitest";
import {
  type MatchableShoppingItem,
  mergeShoppingItems,
  type StoredShoppingItem,
} from "./shopping-list.js";
import type { Unit } from "./units.js";

const now = new Date("2026-12-02T12:00:00Z");
const earlier = new Date("2026-12-02T09:00:00Z");

function product(productId: string, amount?: number, unit: Unit = "g"): MatchableShoppingItem {
  return {
    kind: "product",
    productId,
    name: productId,
    quantity: amount === undefined ? null : { amount, unit },
  };
}

function unmatched(name: string, amount?: number, unit: Unit = "tsp"): MatchableShoppingItem {
  return {
    kind: "unmatched",
    productId: null,
    name,
    quantity: amount === undefined ? null : { amount, unit },
  };
}

function stored(
  id: string,
  item: MatchableShoppingItem,
  bought = false,
  changedAt: Date | null = bought ? earlier : null,
): StoredShoppingItem {
  return { id, ...item, bought, changedAt };
}

/** What a rebuild keeps of each item: its id (null for a new one) and checkmark. */
const kept = (previous: StoredShoppingItem[], built: MatchableShoppingItem[]) =>
  mergeShoppingItems(previous, built, now).map(({ id, bought, changedAt }) => ({
    id,
    bought,
    changedAt,
  }));

const fresh = { id: null, bought: false, changedAt: null };

describe("mergeShoppingItems", () => {
  it.each([
    {
      case: "a first build makes every item new and unchecked",
      previous: [],
      built: [product("onion", 200), unmatched("Spice mix", 1)],
      expected: [fresh, fresh],
    },
    {
      case: "an unchanged checked item keeps its id and checkmark",
      previous: [stored("a", product("onion", 200), true)],
      built: [product("onion", 200)],
      expected: [{ id: "a", bought: true, changedAt: earlier }],
    },
    {
      case: "a checked item whose amount shrank stays bought",
      previous: [stored("a", product("onion", 200), true)],
      built: [product("onion", 100)],
      expected: [{ id: "a", bought: true, changedAt: earlier }],
    },
    {
      case: "a checked item whose amount grew is unchecked as of the rebuild",
      previous: [stored("a", product("onion", 200), true)],
      built: [product("onion", 350)],
      expected: [{ id: "a", bought: false, changedAt: now }],
    },
    {
      case: "an unchecked item whose amount grew keeps its checkmark time",
      previous: [stored("a", product("onion", 200), false, earlier)],
      built: [product("onion", 350)],
      expected: [{ id: "a", bought: false, changedAt: earlier }],
    },
    {
      case: "a checked item without a quantity stays bought",
      previous: [stored("a", product("salt"), true)],
      built: [product("salt")],
      expected: [{ id: "a", bought: true, changedAt: earlier }],
    },
    {
      case: "a Product's item in another dimension is a new item",
      previous: [stored("a", product("onion", 2, "pcs"), true)],
      built: [product("onion", 300, "g")],
      expected: [fresh],
    },
    {
      case: "a Product's items match one per dimension",
      previous: [
        stored("g", product("milk", 100, "g"), true),
        stored("ml", product("milk", 200, "ml")),
      ],
      built: [product("milk", 200, "ml"), product("milk", 100, "g")],
      expected: [
        { id: "ml", bought: false, changedAt: null },
        { id: "g", bought: true, changedAt: earlier },
      ],
    },
    {
      case: "a Product matches by id, whatever its name",
      previous: [stored("a", { ...product("onion", 200), name: "Zwiebel" }, true)],
      built: [product("onion", 200)],
      expected: [{ id: "a", bought: true, changedAt: earlier }],
    },
    {
      case: "an unmatched Ingredient matches by name and unit",
      previous: [stored("a", unmatched("Spice mix", 1), true)],
      built: [unmatched("Spice mix", 1)],
      expected: [{ id: "a", bought: true, changedAt: earlier }],
    },
    {
      case: "an unmatched Ingredient in another unit is a new item",
      previous: [stored("a", unmatched("Spice mix", 1, "tsp"), true)],
      built: [unmatched("Spice mix", 1, "tbsp")],
      expected: [fresh],
    },
    {
      case: "repeated unmatched Ingredients match in order, extra ones are new",
      previous: [
        stored("a", unmatched("Spice mix", 1), true),
        stored("b", unmatched("Spice mix", 2)),
      ],
      built: [unmatched("Spice mix", 1), unmatched("Spice mix", 2), unmatched("Spice mix", 3)],
      expected: [
        { id: "a", bought: true, changedAt: earlier },
        { id: "b", bought: false, changedAt: null },
        fresh,
      ],
    },
    {
      case: "an unmatched Ingredient never matches a Product",
      previous: [stored("a", product("onion", 1, "tsp"), true)],
      built: [unmatched("onion", 1)],
      expected: [fresh],
    },
    {
      case: "items no longer built are dropped",
      previous: [stored("a", product("onion", 200), true), stored("b", product("egg", 2, "pcs"))],
      built: [product("egg", 2, "pcs")],
      expected: [{ id: "b", bought: false, changedAt: null }],
    },
  ])("$case", ({ previous, built, expected }) => {
    expect(kept(previous, built)).toEqual(expected);
  });

  it("returns the built items as built, in their order", () => {
    const built = [
      { ...product("onion", 350), approximate: true },
      { ...unmatched("Spice mix", 1), approximate: false },
    ];
    const merged = mergeShoppingItems([stored("a", product("onion", 200))], built, now);
    expect(merged).toEqual([
      { ...built[0], id: "a", bought: false, changedAt: null },
      { ...built[1], id: null, bought: false, changedAt: null },
    ]);
  });
});
