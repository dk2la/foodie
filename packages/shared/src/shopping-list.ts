import { assertServings, scaleQuantity } from "./servings.js";
import { STORE_SECTIONS, type StoreSection } from "./store-sections.js";
import { type ConversionFacts, convertQuantity, type Quantity, type Unit } from "./units.js";

/**
 * The kinds of stored Shopping Items: built from the Meal Plan ("product", "unmatched"), or added
 * by the user ("manual"), which building the list again keeps.
 */
export const SHOPPING_ITEM_KINDS = ["product", "unmatched", "manual"] as const;
export type ShoppingItemKind = (typeof SHOPPING_ITEM_KINDS)[number];

/**
 * A Shopping Item as the Household's stored Shopping List holds it (ADR 0051).
 * `name` is the Product's name in the UI language, the unmatched Ingredient as it was written, or
 * what the user typed for a manual item (which has no Product and no quantity).
 * `quantity` and `pieces` are not rounded: show them with `roundForCooking`.
 */
export type ShoppingListItem = {
  id: string;
  kind: ShoppingItemKind;
  name: string;
  productId: string | null;
  quantity: Quantity | null;
  /** True when pieces or volume were turned into grams ("~350 g"). */
  approximate: boolean;
  /** The same gram total in pieces ("≈2 pcs"), when the Product has a per-piece weight. */
  pieces: number | null;
  /** The Product's Store Section; "other" for an item without a Product. */
  storeSection: StoreSection;
  /** True when the Household counts the Product as a Pantry Staple (its own mark or the default). */
  pantryStaple: boolean;
  /** Checked off as bought; set item by item, also offline (ADR 0053). */
  bought: boolean;
};

/** A Shopping List as shown: Store Sections in store order, Pantry Staples apart. */
export type GroupedShoppingList = {
  /** Only sections with items; inside one, items keep the list order. */
  sections: { section: StoreSection; items: ShoppingListItem[] }[];
  /** "Check if you have these at home", in store order. */
  pantryStaples: ShoppingListItem[];
};

/**
 * Groups Shopping Items by Store Section in the order of `STORE_SECTIONS` (a walk through a
 * store) and moves Pantry Staples out into their own list.
 */
export function groupShoppingList(items: readonly ShoppingListItem[]): GroupedShoppingList {
  const bySection = new Map<StoreSection, ShoppingListItem[]>();
  const staples = new Map<StoreSection, ShoppingListItem[]>();
  for (const item of items) {
    const groups = item.pantryStaple ? staples : bySection;
    const group = groups.get(item.storeSection);
    if (group) group.push(item);
    else groups.set(item.storeSection, [item]);
  }
  return {
    sections: STORE_SECTIONS.flatMap((section) => {
      const sectionItems = bySection.get(section);
      return sectionItems ? [{ section, items: sectionItems }] : [];
    }),
    pantryStaples: STORE_SECTIONS.flatMap((section) => staples.get(section) ?? []),
  };
}

/** The Household's Shopping List: what to buy for the Planned Meals from `from` to `to`. */
export type ShoppingList = {
  /** ISO dates, YYYY-MM-DD, both inclusive. */
  from: string;
  to: string;
  /** ISO timestamp of when it was built. */
  builtAt: string;
  items: ShoppingListItem[];
};

/** What a Product tells the Shopping List: an id to sum by, plus conversion facts. */
export type ShoppingProduct = ConversionFacts & { id: string };

/** An Ingredient as the Shopping List sees it: `product` is null when no Product was matched. */
export type ShoppingIngredient<P extends ShoppingProduct = ShoppingProduct> = {
  quantity: Quantity | null;
  product: P | null;
};

/** A Planned Meal as the Shopping List sees it: its date, its Servings, and its Recipe. */
export type ShoppingMeal<I extends ShoppingIngredient = ShoppingIngredient> = {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  servings: number;
  recipe: { servings: number; ingredients: readonly I[] };
};

/** Inclusive range of ISO dates (YYYY-MM-DD). */
export type DateRange = { from: string; to: string };

/**
 * A computed Shopping Item. Quantities are not rounded: use `roundForCooking` for display.
 * - `product`: the total of one Product. `quantity` is null when every Ingredient of it had no
 *   quantity ("salt to taste"). `approximate` is true when pieces or volume were turned into
 *   grams through the Product's facts. `pieces` is the same total in pieces, when a gram total's
 *   Product has a per-piece weight ("~350 g, ≈2 pcs").
 * - `unmatched`: an Ingredient with no Product, as it was written, scaled by Servings.
 */
export type ShoppingItem<I extends ShoppingIngredient = ShoppingIngredient> =
  | ProductShoppingItem<NonNullable<I["product"]>>
  | { kind: "unmatched"; ingredient: I; quantity: Quantity | null };

export type ProductShoppingItem<P extends ShoppingProduct = ShoppingProduct> = {
  kind: "product";
  product: P;
  quantity: Quantity | null;
  approximate: boolean;
  pieces?: number;
};

type Dimension = "mass" | "volume" | "count";

const BASE_UNIT: Record<Dimension, Unit> = { mass: "g", volume: "ml", count: "pcs" };

const DIMENSION: Record<Unit, Dimension> = {
  g: "mass",
  kg: "mass",
  ml: "volume",
  l: "volume",
  tsp: "volume",
  tbsp: "volume",
  pcs: "count",
};

/**
 * Builds the Shopping List for the Planned Meals in a date range. Each Ingredient is scaled by
 * its Planned Meal's Servings over the Recipe's Servings, and Ingredients of the same Product
 * are summed:
 * - quantities of one dimension (mass, volume, pieces) add up in g, ml or pcs;
 * - when a Product is used in several dimensions, those its facts can turn into grams are summed
 *   in grams ("1 onion" + "200 g onion" → 350 g); the rest stay as separate Shopping Items of the
 *   same Product, one per dimension, rather than being guessed.
 * Unmatched Ingredients are never merged: each one becomes its own Shopping Item.
 * Items keep the order in which their Product (or unmatched Ingredient) first appears.
 */
export function buildShoppingList<I extends ShoppingIngredient>(
  meals: readonly ShoppingMeal<I>[],
  range: DateRange,
): ShoppingItem<I>[] {
  type Entry =
    | { kind: "product"; product: NonNullable<I["product"]>; quantities: Quantity[] }
    | { kind: "unmatched"; ingredient: I; quantity: Quantity | null };
  const entries: Entry[] = [];
  const byProduct = new Map<string, Extract<Entry, { kind: "product" }>>();

  for (const meal of meals) {
    if (meal.date < range.from || meal.date > range.to) continue;
    assertServings(meal.servings);
    const { recipe } = meal;
    for (const ingredient of recipe.ingredients) {
      const quantity =
        ingredient.quantity === null
          ? null
          : scaleQuantity(ingredient.quantity, recipe.servings, meal.servings);
      const product = ingredient.product as NonNullable<I["product"]> | null;
      if (product === null) {
        entries.push({ kind: "unmatched", ingredient, quantity });
        continue;
      }
      let entry = byProduct.get(product.id);
      if (entry === undefined) {
        entry = { kind: "product", product, quantities: [] };
        byProduct.set(product.id, entry);
        entries.push(entry);
      }
      if (quantity !== null) entry.quantities.push(quantity);
    }
  }

  return entries.flatMap((entry): ShoppingItem<I>[] =>
    entry.kind === "unmatched" ? [entry] : productItems(entry.product, entry.quantities),
  );
}

function productItems<P extends ShoppingProduct>(
  product: P,
  quantities: readonly Quantity[],
): ProductShoppingItem<P>[] {
  if (quantities.length === 0) {
    return [{ kind: "product", product, quantity: null, approximate: false }];
  }

  // Sum per dimension in its base unit; same-dimension conversion never fails.
  const totals = new Map<Dimension, number>();
  for (const quantity of quantities) {
    const dimension = DIMENSION[quantity.unit];
    const base = convertQuantity(quantity, BASE_UNIT[dimension]);
    if (!base.ok) throw new Error("unreachable: same-dimension conversion failed");
    totals.set(dimension, (totals.get(dimension) ?? 0) + base.quantity.amount);
  }

  // Fold into grams the dimensions the Product's facts can convert, if that joins two or more.
  const inGrams = new Map<Dimension, number>();
  for (const [dimension, amount] of totals) {
    const grams = convertQuantity({ amount, unit: BASE_UNIT[dimension] }, "g", product);
    if (grams.ok) inGrams.set(dimension, grams.quantity.amount);
  }
  const fold = totals.size > 1 && inGrams.size > 1;

  const items: ProductShoppingItem<P>[] = [];
  if (fold) {
    let grams = 0;
    for (const amount of inGrams.values()) grams += amount;
    items.push(gramItem(product, grams, true));
  }
  for (const [dimension, amount] of totals) {
    if (fold && inGrams.has(dimension)) continue;
    items.push(
      dimension === "mass"
        ? gramItem(product, amount, false)
        : {
            kind: "product",
            product,
            quantity: { amount, unit: BASE_UNIT[dimension] },
            approximate: false,
          },
    );
  }
  return items;
}

function gramItem<P extends ShoppingProduct>(
  product: P,
  grams: number,
  approximate: boolean,
): ProductShoppingItem<P> {
  const pieces = convertQuantity({ amount: grams, unit: "g" }, "pcs", product);
  return {
    kind: "product",
    product,
    quantity: { amount: grams, unit: "g" },
    approximate,
    ...(pieces.ok ? { pieces: pieces.quantity.amount } : {}),
  };
}

/** What a rebuild needs of a built Shopping Item to find the stored one it continues. */
export type MatchableShoppingItem = {
  kind: "product" | "unmatched";
  productId: string | null;
  name: string;
  quantity: Quantity | null;
};

/** A bought checkmark and when a device last set it (ADR 0053); `changedAt` is null until set. */
export type ShoppingCheckmark = { bought: boolean; changedAt: Date | null };

/** A built Shopping Item as stored before a rebuild. */
export type StoredShoppingItem = MatchableShoppingItem & ShoppingCheckmark & { id: string };

/**
 * Carries stored Shopping Items over into a rebuilt list (ADR 0065). A built item continues the
 * stored one with the same Product and unit (a Product has one item per dimension) or, for an
 * unmatched Ingredient, the same name and unit; repeated keys match in order. A match keeps its
 * id, so a checkmark queued offline for it still lands, and its checkmark, except that a bought
 * item whose amount grew is unchecked as of `now`: what was bought is no longer enough. Built
 * items without a match get id null (new); stored items left over are gone from the list.
 */
export function mergeShoppingItems<T extends MatchableShoppingItem>(
  stored: readonly StoredShoppingItem[],
  built: readonly T[],
  now: Date,
): (T & ShoppingCheckmark & { id: string | null })[] {
  const byKey = new Map<string, StoredShoppingItem[]>();
  for (const item of stored) {
    const key = matchKey(item);
    if (key === null) continue;
    const queue = byKey.get(key);
    if (queue) queue.push(item);
    else byKey.set(key, [item]);
  }
  return built.map((item) => {
    const key = matchKey(item);
    const previous = key === null ? undefined : byKey.get(key)?.shift();
    if (!previous) return { ...item, id: null, bought: false, changedAt: null };
    const grew =
      previous.quantity !== null &&
      item.quantity !== null &&
      item.quantity.amount > previous.quantity.amount * (1 + 1e-9);
    return previous.bought && grew
      ? { ...item, id: previous.id, bought: false, changedAt: now }
      : { ...item, id: previous.id, bought: previous.bought, changedAt: previous.changedAt };
  });
}

/** Null for a Product item whose Product is gone: there is nothing to match it by. */
function matchKey({ kind, productId, name, quantity }: MatchableShoppingItem): string | null {
  const unit = quantity?.unit ?? "";
  if (kind === "unmatched") return JSON.stringify([kind, name, unit]);
  return productId === null ? null : JSON.stringify([kind, productId, unit]);
}
