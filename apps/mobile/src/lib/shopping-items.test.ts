import type { Quantity, ShoppingList, ShoppingListItem } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  customRange,
  quantityText,
  rangeOfDays,
  shoppingListText,
  toBuyFirst,
  withCheckmarks,
  withManualEdits,
  withPantryStaple,
} from "./shopping-items";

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
    storeSection: "produce",
    pantryStaple: false,
    bought: false,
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

describe("withPantryStaple", () => {
  const item = (id: string, productId: string | null): ShoppingListItem => ({
    id,
    kind: productId ? "product" : "unmatched",
    name: id,
    productId,
    quantity: null,
    approximate: false,
    pieces: null,
    storeSection: "other",
    pantryStaple: false,
    bought: false,
  });
  const list: ShoppingList = {
    from: "2026-12-02",
    to: "2026-12-02",
    builtAt: "2026-12-02T10:00:00.000Z",
    items: [item("milk g", "milk"), item("milk ml", "milk"), item("salt", "salt")],
  };

  it("marks every item of the Product", () => {
    expect(withPantryStaple(list, "milk", true)?.items.map((i) => i.pantryStaple)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("leaves a list without the Product, or no list, as it is", () => {
    expect(withPantryStaple(list, "dill", true)).toBe(list);
    expect(withPantryStaple(null, "milk", true)).toBeNull();
  });
});

describe("withCheckmarks", () => {
  const item = (id: string, bought = false): ShoppingListItem => ({
    id,
    kind: "unmatched",
    name: id,
    productId: null,
    quantity: null,
    approximate: false,
    pieces: null,
    storeSection: "other",
    pantryStaple: false,
    bought,
  });
  const list = { from: "2026-12-02", to: "2026-12-02", items: [item("a"), item("b", true)] };
  const at = "2026-12-02T10:00:00Z";

  it("returns the list as it is without checkmarks", () => {
    expect(withCheckmarks(list, [])).toBe(list);
  });

  it("applies queued checkmarks, the latest per item winning", () => {
    const shown = withCheckmarks(list, [
      { id: "a", bought: true, changedAt: at },
      { id: "b", bought: false, changedAt: at },
      { id: "a", bought: false, changedAt: at },
      { id: "a", bought: true, changedAt: at },
    ]);
    expect(shown.items.map((i) => [i.id, i.bought])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(list.items.map((i) => i.bought)).toEqual([false, true]);
  });

  it("ignores checkmarks of items no longer in the list (built again)", () => {
    expect(withCheckmarks(list, [{ id: "gone", bought: true, changedAt: at }]).items).toEqual(
      list.items,
    );
  });
});

describe("toBuyFirst", () => {
  it("moves bought items after the rest, keeping the order of each", () => {
    const items = [
      { id: 1, bought: true },
      { id: 2, bought: false },
      { id: 3, bought: true },
      { id: 4, bought: false },
    ];
    expect(toBuyFirst(items).map((i) => i.id)).toEqual([2, 4, 1, 3]);
  });
});

const shopping = (fields: Partial<ShoppingListItem> & { id: string }): ShoppingListItem => ({
  kind: "product",
  name: fields.id,
  productId: fields.id,
  quantity: null,
  approximate: false,
  pieces: null,
  storeSection: "other",
  pantryStaple: false,
  bought: false,
  ...fields,
});

describe("withManualEdits", () => {
  const at = "2026-12-02T10:00:00Z";
  const list: ShoppingList = {
    from: "2026-12-02",
    to: "2026-12-02",
    builtAt: at,
    items: [shopping({ id: "salt" })],
  };
  const names = (l: ShoppingList) => l.items.map((i) => i.name);

  it("returns the list as it is without edits", () => {
    expect(withManualEdits(list, [])).toBe(list);
  });

  it("adds, renames and removes manual items in the order the edits were made", () => {
    const shown = withManualEdits(list, [
      { type: "add", id: "t", name: "Towels", changedAt: at },
      { type: "add", id: "b", name: "Batteries", changedAt: at },
      { type: "rename", id: "t", name: "Paper towels", changedAt: at },
      { type: "remove", id: "b" },
    ]);
    expect(names(shown)).toEqual(["salt", "Paper towels"]);
    expect(shown.items[1]).toEqual(
      shopping({ id: "t", kind: "manual", name: "Paper towels", productId: null }),
    );
  });

  it("adds an item already in the list (sent, not reloaded yet) only once", () => {
    const sent = withManualEdits(list, [{ type: "add", id: "t", name: "Towels", changedAt: at }]);
    expect(
      names(withManualEdits(sent, [{ type: "add", id: "t", name: "Towels", changedAt: at }])),
    ).toEqual(["salt", "Towels"]);
  });

  it("ignores edits of items no longer in the list", () => {
    expect(
      names(withManualEdits(list, [{ type: "rename", id: "gone", name: "x", changedAt: at }])),
    ).toEqual(["salt"]);
  });
});

describe("shoppingListText", () => {
  const list: ShoppingList = {
    from: "2026-12-02",
    to: "2026-12-04",
    builtAt: "2026-12-02T10:00:00Z",
    items: [
      shopping({ id: "Milk", storeSection: "dairy", quantity: { amount: 1515, unit: "ml" } }),
      shopping({ id: "Towels", kind: "manual", productId: null }),
      shopping({ id: "Onion", storeSection: "produce", quantity: { amount: 333.3, unit: "g" } }),
      shopping({ id: "Dill", storeSection: "produce", bought: true }),
      shopping({ id: "Salt", storeSection: "spices", pantryStaple: true }),
    ],
  };

  it("lists what is left to buy by Store Section, rounded, with the Pantry Staples last", () => {
    const text = shoppingListText(list, {
      title: "Shopping list",
      sectionName: (section) => section.toUpperCase(),
      pantryStaples: "At home?",
      format: ({ amount, unit }) => `${amount} ${unit}`,
    });
    expect(text).toBe(
      [
        "Shopping list",
        "",
        "PRODUCE",
        "• Onion — 335 g",
        "",
        "DAIRY",
        "• Milk — 1.5 l",
        "",
        "OTHER",
        "• Towels",
        "",
        "At home?",
        "• Salt",
      ].join("\n"),
    );
  });

  it("is only the title when everything is bought", () => {
    const bought = { ...list, items: list.items.map((i) => ({ ...i, bought: true })) };
    expect(
      shoppingListText(bought, {
        title: "Shopping list",
        sectionName: (s) => s,
        pantryStaples: "At home?",
        format: () => "",
      }),
    ).toBe("Shopping list");
  });
});
