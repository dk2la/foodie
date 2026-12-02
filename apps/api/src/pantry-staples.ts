import { type Db, schema } from "@foodie/db";
import { zValidator } from "@hono/zod-validator";
import { and, eq, lt } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CallerEnv } from "./caller.js";
import { isUuid } from "./recipes.js";
import { requireDb } from "./require-db.js";

const { pantryStaples, products } = schema;

const pantryStapleEdit = z.object({
  pantryStaple: z.boolean(),
  changedAt: z.iso.datetime({ offset: true }),
});

/**
 * The caller's Household's Pantry Staple marks (ADR 0056): `PUT /:productId` marks or unmarks a
 * Product, overriding its default. Last-write-wins by device time, so it can be queued offline.
 */
export function pantryStaplesRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>().use(authed).put(
    "/:productId",
    zValidator("json", pantryStapleEdit, (result, c) => {
      if (!result.success) return c.json({ error: "invalid pantry staple" as const }, 400);
    }),
    async (c) => {
      const productId = c.req.param("productId");
      const { pantryStaple, changedAt } = c.req.valid("json");
      const saved = isUuid(productId)
        ? await savePantryStaple(
            requireDb(db),
            c.var.caller.householdId,
            productId,
            pantryStaple,
            new Date(changedAt),
          )
        : null;
      if (saved === null) return c.json({ error: "not found" as const }, 404);
      return c.json({ productId, pantryStaple: saved }, 200);
    },
  );
}

/**
 * Marks (or unmarks) a Product as the Household's Pantry Staple as of `changedAt` on the device:
 * an edit older than the stored one changes nothing, and a future `changedAt` counts as now.
 * Returns whether it is a Pantry Staple afterwards, or null when no such Product exists.
 */
export async function savePantryStaple(
  db: Db,
  householdId: string,
  productId: string,
  pantryStaple: boolean,
  changedAt: Date,
): Promise<boolean | null> {
  const [product] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, productId));
  if (!product) return null;

  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  await db
    .insert(pantryStaples)
    .values({ householdId, productId, pantryStaple, changedAt: at })
    .onConflictDoUpdate({
      target: [pantryStaples.householdId, pantryStaples.productId],
      set: { pantryStaple, changedAt: at },
      setWhere: lt(pantryStaples.changedAt, at),
    });
  const [row] = await db
    .select({ pantryStaple: pantryStaples.pantryStaple })
    .from(pantryStaples)
    .where(and(eq(pantryStaples.householdId, householdId), eq(pantryStaples.productId, productId)));
  return row?.pantryStaple ?? pantryStaple;
}
