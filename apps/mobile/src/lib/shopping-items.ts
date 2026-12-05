import {
  addDays,
  convertQuantity,
  type DateRange,
  groupShoppingList,
  MEAL_PLAN_MAX_DAYS,
  type Quantity,
  roundForCooking,
  type ShoppingList,
  type ShoppingListItem,
  type StoreSection,
} from "@foodie/shared";

// Plain functions for the Shopping tab, so they run in tests.

/** The date ranges offered: 1, 2, 3 days and a week, starting today. */
export const RANGE_DAYS = [1, 2, 3, 7] as const;

/** `days` days starting on `from`. */
export function rangeOfDays(from: string, days: number): DateRange {
  return { from, to: addDays(from, days - 1) };
}

/**
 * A custom range the API accepts: `to` moved to `from` when before it, and to the last day
 * allowed when the range is longer than MEAL_PLAN_MAX_DAYS.
 */
export function customRange(from: string, to: string): DateRange {
  const last = addDays(from, MEAL_PLAN_MAX_DAYS - 1);
  return { from, to: to < from ? from : to > last ? last : to };
}

/**
 * What to show for a Shopping Item's quantity: rounded with `roundForCooking`, in kg or l from
 * 1000 g or ml, "~" before a total that went through conversion, and the same in pieces after it.
 * Empty when no quantity is known. `format` writes one quantity, e.g. "350 g".
 */
export function quantityText(item: ShoppingListItem, format: (quantity: Quantity) => string) {
  if (!item.quantity) return "";
  const total = format(roundForCooking(readable(item.quantity)));
  const pieces =
    item.pieces === null
      ? ""
      : `, ≈${format(roundForCooking({ amount: item.pieces, unit: "pcs" }))}`;
  return `${item.approximate ? "~" : ""}${total}${pieces}`;
}

/** The list with every item of Product `productId` marked (or unmarked) as a Pantry Staple. */
export function withPantryStaple(
  list: ShoppingList | null | undefined,
  productId: string,
  pantryStaple: boolean,
): ShoppingList | null | undefined {
  if (!list?.items.some((item) => item.productId === productId)) return list;
  return {
    ...list,
    items: list.items.map((item) =>
      item.productId === productId ? { ...item, pantryStaple } : item,
    ),
  };
}

function readable(quantity: Quantity): Quantity {
  const bigger = quantity.unit === "g" ? "kg" : quantity.unit === "ml" ? "l" : null;
  if (!bigger || quantity.amount < 1000) return quantity;
  const converted = convertQuantity(quantity, bigger);
  return converted.ok ? converted.quantity : quantity;
}

/** Checking a Shopping Item off as bought, or unchecking it, as queued on the device. */
export type Checkmark = {
  id: string;
  bought: boolean;
  /** When the user tapped it; the server keeps the latest (ADR 0015). */
  changedAt: string;
};

/** The list as the user expects it: checkmarks not sent yet applied in order (latest wins). */
export function withCheckmarks<L extends { items: ShoppingListItem[] }>(
  list: L,
  checkmarks: readonly Checkmark[],
): L {
  if (!checkmarks.length) return list;
  const bought = new Map(checkmarks.map((c) => [c.id, c.bought]));
  return {
    ...list,
    items: list.items.map((item) => {
      const value = bought.get(item.id);
      return value === undefined || value === item.bought ? item : { ...item, bought: value };
    }),
  };
}

/** Items still to buy first, bought ones after them, each in their own order. */
export function toBuyFirst<I extends { bought: boolean }>(items: readonly I[]): I[] {
  return [...items.filter((i) => !i.bought), ...items.filter((i) => i.bought)];
}

/** Adding, renaming or removing a manual item, as queued on the device (ADR 0062). */
export type ManualEdit =
  | { type: "add"; id: string; name: string; changedAt: string }
  | { type: "rename"; id: string; name: string; changedAt: string }
  | { type: "remove"; id: string };

/** The list as the user expects it: manual item edits not sent yet applied in order. */
export function withManualEdits<L extends { items: ShoppingListItem[] }>(
  list: L,
  edits: readonly ManualEdit[],
): L {
  if (!edits.length) return list;
  let items = list.items;
  for (const edit of edits) {
    if (edit.type === "add") {
      if (items.some((item) => item.id === edit.id)) continue;
      items = [
        ...items,
        {
          id: edit.id,
          kind: "manual",
          name: edit.name,
          productId: null,
          quantity: null,
          approximate: false,
          pieces: null,
          storeSection: "other",
          pantryStaple: false,
          bought: false,
        },
      ];
    } else if (edit.type === "rename") {
      items = items.map((item) => (item.id === edit.id ? { ...item, name: edit.name } : item));
    } else {
      items = items.filter((item) => item.id !== edit.id);
    }
  }
  return { ...list, items };
}

/**
 * The Shopping List as plain text to share: what is left to buy, by Store Section in store order,
 * quantities rounded as on screen, then the Pantry Staples to check at home. Bought items are left
 * out. `format` writes one quantity, e.g. "350 g".
 */
export function shoppingListText(
  list: ShoppingList,
  words: {
    title: string;
    sectionName: (section: StoreSection) => string;
    /** The heading of the Pantry Staples block. */
    pantryStaples: string;
    format: (quantity: Quantity) => string;
  },
): string {
  const line = (item: ShoppingListItem) => {
    const quantity = quantityText(item, words.format);
    return quantity ? `• ${item.name} — ${quantity}` : `• ${item.name}`;
  };
  const { sections, pantryStaples } = groupShoppingList(list.items.filter((i) => !i.bought));
  const blocks = sections.map(({ section, items }) =>
    [words.sectionName(section), ...items.map(line)].join("\n"),
  );
  if (pantryStaples.length) {
    blocks.push([words.pantryStaples, ...pantryStaples.map(line)].join("\n"));
  }
  return [words.title, ...blocks].join("\n\n");
}
