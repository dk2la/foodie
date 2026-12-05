import { type Db, schema } from "@foodie/db";
import {
  buildShoppingList,
  type DateRange,
  isLanguage,
  type Language,
  mealPlanRangeSchema,
  mergeShoppingItems,
  type ShoppingList,
  type ShoppingListItem,
  type StoredShoppingItem,
  type StoreSection,
  type Unit,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { analytics } from "./analytics.js";
import type { CallerEnv } from "./caller.js";
import { getMealPlan } from "./meal-plan.js";
import { isUuid, requestLanguage, type Tx } from "./recipes.js";
import { requireDb } from "./require-db.js";

const { pantryStaples, productNames, products, shoppingItems, shoppingLists } = schema;

const checkmarkEdit = z.object({
  bought: z.boolean(),
  changedAt: z.iso.datetime({ offset: true }),
});

/** What the user types for a manual item, e.g. "Paper towels" or "2 rolls of paper towels". */
const manualName = z.string().trim().min(1).max(200);

const manualItemAdd = z.object({
  /** Made on the device, so an item added offline can be edited before it is sent. */
  id: z.uuid(),
  name: manualName,
  changedAt: z.iso.datetime({ offset: true }),
});

const manualItemEdit = z.object({
  name: manualName,
  changedAt: z.iso.datetime({ offset: true }),
});

/**
 * The caller's Household's Shopping List (ADR 0051). Product names come in the UI language from
 * `Accept-Language`.
 */
export function shoppingListRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const language = await requestLanguage(
        requireDb(db),
        c.var.caller.userId,
        c.req.header("accept-language"),
      );
      return c.json(
        { shoppingList: await getShoppingList(requireDb(db), c.var.caller.householdId, language) },
        200,
      );
    })
    .put(
      "/",
      zValidator("json", mealPlanRangeSchema, (result, c) => {
        if (!result.success) return c.json({ error: "invalid date range" as const }, 400);
      }),
      async (c) => {
        const language = await requestLanguage(
          requireDb(db),
          c.var.caller.userId,
          c.req.header("accept-language"),
        );
        const { userId, householdId } = c.var.caller;
        const range = c.req.valid("json");
        const list = await rebuildShoppingList(requireDb(db), householdId, range, language);
        await analytics.track(userId, "shopping_list_generated", {
          household_id: householdId,
          days: daysIn(range),
          items: list.items.length,
        });
        return c.json(list, 200);
      },
    )
    .put(
      "/items/:id/bought",
      zValidator("json", checkmarkEdit, (result, c) => {
        if (!result.success) return c.json({ error: "invalid checkmark" as const }, 400);
      }),
      async (c) => {
        const id = c.req.param("id");
        const { bought, changedAt } = c.req.valid("json");
        const saved = isUuid(id)
          ? await saveCheckmark(
              requireDb(db),
              c.var.caller.householdId,
              id,
              bought,
              new Date(changedAt),
            )
          : null;
        if (saved === null) return c.json({ error: "not found" as const }, 404);
        return c.json({ bought: saved }, 200);
      },
    )
    .post(
      "/items",
      zValidator("json", manualItemAdd, (result, c) => {
        if (!result.success) return c.json({ error: "invalid item" as const }, 400);
      }),
      async (c) => {
        const { id, name, changedAt } = c.req.valid("json");
        const added = await addManualItem(
          requireDb(db),
          c.var.caller.householdId,
          id,
          name,
          new Date(changedAt),
        );
        if (added === null) return c.json({ error: "not found" as const }, 404);
        return c.json(added.item, added.created ? 201 : 200);
      },
    )
    .patch(
      "/items/:id",
      zValidator("json", manualItemEdit, (result, c) => {
        if (!result.success) return c.json({ error: "invalid item" as const }, 400);
      }),
      async (c) => {
        const id = c.req.param("id");
        const { name, changedAt } = c.req.valid("json");
        const saved = isUuid(id)
          ? await renameManualItem(
              requireDb(db),
              c.var.caller.householdId,
              id,
              name,
              new Date(changedAt),
            )
          : null;
        if (saved === null) return c.json({ error: "not found" as const }, 404);
        return c.json({ name: saved }, 200);
      },
    )
    .delete("/items/:id", async (c) => {
      const id = c.req.param("id");
      if (isUuid(id)) {
        await requireDb(db)
          .delete(shoppingItems)
          .where(
            and(
              eq(shoppingItems.id, id),
              eq(shoppingItems.householdId, c.var.caller.householdId),
              eq(shoppingItems.kind, "manual"),
            ),
          );
      }
      return c.body(null, 204);
    });
}

/**
 * Adds a manual item with the id made on the device at the end of the Household's Shopping List
 * (ADR 0062). Adding the same id again changes nothing, so a retried request is harmless.
 * Returns the item and whether it was created, or null when the Household has no Shopping List
 * (or the id is another Household's item).
 */
export async function addManualItem(
  db: Db,
  householdId: string,
  id: string,
  name: string,
  changedAt: Date,
): Promise<{ item: ShoppingListItem; created: boolean } | null> {
  const [list] = await db
    .select({ householdId: shoppingLists.householdId })
    .from(shoppingLists)
    .where(eq(shoppingLists.householdId, householdId));
  if (!list) return null;

  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  const created = await db
    .insert(shoppingItems)
    .values({
      id,
      householdId,
      kind: "manual",
      name,
      nameChangedAt: at,
      position: sql`(select coalesce(max(${shoppingItems.position}), -1) + 1 from ${shoppingItems} where ${shoppingItems.householdId} = ${householdId})`,
    })
    .onConflictDoNothing({ target: shoppingItems.id })
    .returning({ id: shoppingItems.id });

  const [row] = await db
    .select({ name: shoppingItems.name, bought: shoppingItems.bought })
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.id, id),
        eq(shoppingItems.householdId, householdId),
        eq(shoppingItems.kind, "manual"),
      ),
    );
  if (!row) return null;
  return { item: manualItem(id, row.name, row.bought), created: created.length > 0 };
}

/**
 * Renames a manual item as of `changedAt` on the device: an older edit changes nothing, and a
 * future `changedAt` counts as now. Returns the name afterwards, or null when the Household has no
 * such manual item.
 */
export async function renameManualItem(
  db: Db,
  householdId: string,
  id: string,
  name: string,
  changedAt: Date,
): Promise<string | null> {
  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  const mine = and(
    eq(shoppingItems.id, id),
    eq(shoppingItems.householdId, householdId),
    eq(shoppingItems.kind, "manual"),
  );
  await db
    .update(shoppingItems)
    .set({ name, nameChangedAt: at })
    .where(and(mine, or(isNull(shoppingItems.nameChangedAt), lt(shoppingItems.nameChangedAt, at))));
  const [row] = await db.select({ name: shoppingItems.name }).from(shoppingItems).where(mine);
  return row?.name ?? null;
}

function manualItem(id: string, name: string, bought: boolean): ShoppingListItem {
  return {
    id,
    kind: "manual",
    name,
    productId: null,
    quantity: null,
    approximate: false,
    pieces: null,
    storeSection: "other",
    pantryStaple: false,
    bought,
  };
}

/** How many days the range covers, both ends included. */
function daysIn({ from, to }: DateRange): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/**
 * Checks a Shopping Item off as bought, or unchecks it, as of `changedAt` on the device (ADR 0053):
 * an edit older than the stored one changes nothing, and a future `changedAt` counts as now.
 * Returns whether the item is bought afterwards, or null when the Household has no such item
 * (e.g. the list was built again meanwhile).
 */
export async function saveCheckmark(
  db: Db,
  householdId: string,
  itemId: string,
  bought: boolean,
  changedAt: Date,
): Promise<boolean | null> {
  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  const mine = and(eq(shoppingItems.id, itemId), eq(shoppingItems.householdId, householdId));
  await db
    .update(shoppingItems)
    .set({ bought, changedAt: at })
    .where(and(mine, or(isNull(shoppingItems.changedAt), lt(shoppingItems.changedAt, at))));
  const [row] = await db.select({ bought: shoppingItems.bought }).from(shoppingItems).where(mine);
  return row?.bought ?? null;
}

/**
 * Builds the Shopping List for the Household's Planned Meals from `range.from` to `range.to` and
 * stores it in place of the previous one. Built again for the same range, items that are still
 * there keep their ids and checkmarks (ADR 0065); for another range they start unchecked.
 */
export async function rebuildShoppingList(
  db: Db,
  householdId: string,
  range: DateRange,
  language: Language = "en",
): Promise<ShoppingList> {
  await db.transaction(async (tx) => {
    // Creates the list or, if there is one, waits for and holds its row lock.
    await tx
      .insert(shoppingLists)
      .values({ householdId, fromDate: range.from, toDate: range.to, language })
      .onConflictDoNothing({ target: shoppingLists.householdId });
    const [list] = await lockShoppingList(tx, householdId);
    const sameRange = list?.fromDate === range.from && list.toDate === range.to;
    await storeBuiltItems(tx, householdId, range, language, sameRange);
  });

  const stored = await getShoppingList(db, householdId, language);
  if (!stored) throw new Error("A just built Shopping List was not found");
  return stored;
}

/**
 * Builds the Household's stored Shopping List again when a Meal Plan change on one of `dates`
 * (ISO, YYYY-MM-DD) falls in its range, keeping manual items and checkmarks (ADR 0065). Call it
 * after every change to Planned Meals, with the dates they had before and after, in the same
 * transaction as the change when there is one.
 */
export async function rebuildShoppingListIfAffected(
  db: Db | Tx,
  householdId: string,
  dates: readonly string[],
): Promise<void> {
  if (!dates.length) return;
  await db.transaction(async (tx) => {
    const [list] = await lockShoppingList(tx, householdId);
    if (!list || !dates.some((date) => date >= list.fromDate && date <= list.toDate)) return;
    const language = isLanguage(list.language) ? list.language : "en";
    await storeBuiltItems(
      tx,
      householdId,
      { from: list.fromDate, to: list.toDate },
      language,
      true,
    );
  });
}

/** The Household's Shopping List row, locked so rebuilds of it happen one at a time. */
function lockShoppingList(tx: Tx, householdId: string) {
  return tx
    .select({
      fromDate: shoppingLists.fromDate,
      toDate: shoppingLists.toDate,
      language: shoppingLists.language,
    })
    .from(shoppingLists)
    .where(eq(shoppingLists.householdId, householdId))
    .for("update");
}

/**
 * Builds the items for the range and stores them in place of the built ones, carrying matched
 * items' ids and checkmarks over when `keep`. Manual items stay: the user added them, the Meal
 * Plan didn't (ADR 0062). The caller holds the list's row lock.
 */
async function storeBuiltItems(
  tx: Tx,
  householdId: string,
  range: DateRange,
  language: Language,
  keep: boolean,
): Promise<void> {
  const { plannedMeals } = await getMealPlan(tx, householdId, range, language);
  const built = buildShoppingList(
    plannedMeals.map((meal) => ({
      date: meal.date,
      servings: meal.servings,
      recipe: { servings: meal.recipe.servings, ingredients: meal.recipe.ingredients ?? [] },
    })),
    range,
  );

  const builtRows = (
    await tx
      .select({
        id: shoppingItems.id,
        kind: shoppingItems.kind,
        productId: shoppingItems.productId,
        name: shoppingItems.name,
        amount: shoppingItems.amount,
        unit: shoppingItems.unit,
        bought: shoppingItems.bought,
        changedAt: shoppingItems.changedAt,
      })
      .from(shoppingItems)
      .where(and(eq(shoppingItems.householdId, householdId), ne(shoppingItems.kind, "manual")))
      // A checkmark arriving meanwhile waits, then applies to the stored item (ADR 0053).
      .for("update")
  ).map(
    ({ kind, amount, unit, ...item }): StoredShoppingItem => ({
      ...item,
      kind: kind === "product" ? "product" : "unmatched",
      quantity: amount !== null && unit !== null ? { amount, unit: unit as Unit } : null,
    }),
  );

  const merged = mergeShoppingItems(
    keep ? builtRows : [],
    built.map((item) =>
      item.kind === "product"
        ? {
            kind: item.kind,
            productId: item.product.id,
            name: item.product.name,
            quantity: item.quantity,
            approximate: item.approximate,
            pieces: item.pieces ?? null,
          }
        : {
            kind: item.kind,
            productId: null,
            name: item.ingredient.name,
            quantity: item.quantity,
            approximate: false,
            pieces: null,
          },
    ),
    new Date(),
  );

  await tx
    .update(shoppingLists)
    .set({ fromDate: range.from, toDate: range.to, language, builtAt: new Date() })
    .where(eq(shoppingLists.householdId, householdId));
  const kept = new Set(merged.flatMap((item) => (item.id === null ? [] : [item.id])));
  const gone = builtRows.filter((row) => !kept.has(row.id)).map((row) => row.id);
  if (gone.length) await tx.delete(shoppingItems).where(inArray(shoppingItems.id, gone));
  if (!merged.length) return;
  await tx
    .insert(shoppingItems)
    .values(
      merged.map(({ id, quantity, ...item }, position) => ({
        ...item,
        id: id ?? crypto.randomUUID(),
        householdId,
        position,
        amount: quantity?.amount ?? null,
        unit: quantity?.unit ?? null,
      })),
    )
    .onConflictDoUpdate({
      target: shoppingItems.id,
      set: {
        position: sql`excluded.position`,
        name: sql`excluded.name`,
        amount: sql`excluded.amount`,
        unit: sql`excluded.unit`,
        approximate: sql`excluded.approximate`,
        pieces: sql`excluded.pieces`,
        bought: sql`excluded.bought`,
        changedAt: sql`excluded.changed_at`,
      },
    });
}

/** The Household's stored Shopping List, or null if it never built one. */
export async function getShoppingList(
  db: Db,
  householdId: string,
  language: Language = "en",
): Promise<ShoppingList | null> {
  const [list] = await db
    .select()
    .from(shoppingLists)
    .where(eq(shoppingLists.householdId, householdId));
  if (!list) return null;

  const rows = await db
    .select({
      id: shoppingItems.id,
      kind: shoppingItems.kind,
      name: sql<string>`coalesce(${productNames.name}, ${products.name}, ${shoppingItems.name})`,
      productId: shoppingItems.productId,
      amount: shoppingItems.amount,
      unit: shoppingItems.unit,
      approximate: shoppingItems.approximate,
      pieces: shoppingItems.pieces,
      storeSection: sql<StoreSection>`coalesce(${products.storeSection}, 'other')`,
      // The Household's own mark first, then the Product's default (ADR 0056).
      pantryStaple: sql<boolean>`coalesce(${pantryStaples.pantryStaple}, ${products.pantryStaple}, false)`,
      bought: shoppingItems.bought,
    })
    .from(shoppingItems)
    .leftJoin(products, eq(products.id, shoppingItems.productId))
    .leftJoin(
      productNames,
      and(eq(productNames.productId, products.id), eq(productNames.language, language)),
    )
    .leftJoin(
      pantryStaples,
      and(
        eq(pantryStaples.householdId, shoppingItems.householdId),
        eq(pantryStaples.productId, shoppingItems.productId),
      ),
    )
    .where(eq(shoppingItems.householdId, householdId))
    // Built items first, then manual ones, each in the order they were made.
    .orderBy(sql`${shoppingItems.kind} = 'manual'`, asc(shoppingItems.position));

  return {
    from: list.fromDate,
    to: list.toDate,
    builtAt: list.builtAt.toISOString(),
    items: rows.map(
      ({ amount, unit, ...item }): ShoppingListItem => ({
        ...item,
        quantity: amount !== null && unit !== null ? { amount, unit: unit as Unit } : null,
      }),
    ),
  };
}
