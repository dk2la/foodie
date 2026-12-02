import { type Db, schema } from "@foodie/db";
import {
  buildShoppingList,
  type DateRange,
  type Language,
  mealPlanRangeSchema,
  type ShoppingList,
  type ShoppingListItem,
  type StoreSection,
  type Unit,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { analytics } from "./analytics.js";
import type { CallerEnv } from "./caller.js";
import { getMealPlan } from "./meal-plan.js";
import { isUuid, need, requestLanguage } from "./recipes.js";

const { pantryStaples, productNames, products, shoppingItems, shoppingLists } = schema;

const checkmarkEdit = z.object({
  bought: z.boolean(),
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
        need(db),
        c.var.caller.userId,
        c.req.header("accept-language"),
      );
      return c.json(
        { shoppingList: await getShoppingList(need(db), c.var.caller.householdId, language) },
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
          need(db),
          c.var.caller.userId,
          c.req.header("accept-language"),
        );
        const { userId, householdId } = c.var.caller;
        const range = c.req.valid("json");
        const list = await rebuildShoppingList(need(db), householdId, range, language);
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
          ? await saveCheckmark(need(db), c.var.caller.householdId, id, bought, new Date(changedAt))
          : null;
        if (saved === null) return c.json({ error: "not found" as const }, 404);
        return c.json({ bought: saved }, 200);
      },
    );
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
 * stores it in place of the previous one.
 */
export async function rebuildShoppingList(
  db: Db,
  householdId: string,
  range: DateRange,
  language: Language = "en",
): Promise<ShoppingList> {
  const { plannedMeals } = await getMealPlan(db, householdId, range, language);
  const items = buildShoppingList(
    plannedMeals.map((meal) => ({
      date: meal.date,
      servings: meal.servings,
      recipe: { servings: meal.recipe.servings, ingredients: meal.recipe.ingredients ?? [] },
    })),
    range,
  );

  await db.transaction(async (tx) => {
    const list = { fromDate: range.from, toDate: range.to, builtAt: new Date() };
    await tx
      .insert(shoppingLists)
      .values({ householdId, ...list })
      .onConflictDoUpdate({ target: shoppingLists.householdId, set: list });
    await tx.delete(shoppingItems).where(eq(shoppingItems.householdId, householdId));
    if (!items.length) return;
    await tx.insert(shoppingItems).values(
      items.map((item, position) =>
        item.kind === "product"
          ? {
              householdId,
              position,
              kind: item.kind,
              productId: item.product.id,
              name: item.product.name,
              amount: item.quantity?.amount ?? null,
              unit: item.quantity?.unit ?? null,
              approximate: item.approximate,
              pieces: item.pieces ?? null,
            }
          : {
              householdId,
              position,
              kind: item.kind,
              productId: null,
              name: item.ingredient.name,
              amount: item.quantity?.amount ?? null,
              unit: item.quantity?.unit ?? null,
            },
      ),
    );
  });

  const stored = await getShoppingList(db, householdId, language);
  if (!stored) throw new Error("A just built Shopping List was not found");
  return stored;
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
    .orderBy(asc(shoppingItems.position));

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
