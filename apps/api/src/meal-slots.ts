import { type Db, schema } from "@foodie/db";
import {
  type DefaultMealSlot,
  type MealSlot,
  mealSlotInputSchema,
  mealSlotOrderSchema,
  removeMealSlotSchema,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, count, eq, max, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CallerEnv } from "./caller.js";
import { requireDb } from "./require-db.js";
import { rebuildShoppingListIfAffected } from "./shopping-list.js";

const { mealSlots, plannedMeals, planTemplateMeals } = schema;

const idParam = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "meal slot not found" as const }, 404);
});

const invalid = <T extends string>(error: T) =>
  ((result, c) => {
    if (!result.success) return c.json({ error, issues: result.error.issues }, 400);
  }) satisfies Parameters<typeof zValidator>[2];

/**
 * Editing the caller's Household's Meal Slots (ADR 0041): rename, add, reorder, remove.
 * Every query is scoped by `householdId` (ADR 0007). The Meal Slots are read with the Meal Plan.
 */
export function mealSlotRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .post("/", zValidator("json", mealSlotInputSchema, invalid("invalid meal slot")), async (c) => {
      const slot = await addMealSlot(
        requireDb(db),
        c.var.caller.householdId,
        c.req.valid("json").name,
      );
      return c.json(slot, 201);
    })
    .put(
      "/order",
      zValidator("json", mealSlotOrderSchema, invalid("invalid meal slot order")),
      async (c) => {
        const slots = await reorderMealSlots(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("json").ids,
        );
        if (!slots) return c.json({ error: "not the household's meal slots" as const }, 400);
        return c.json({ mealSlots: slots }, 200);
      },
    )
    .patch(
      "/:id",
      idParam,
      zValidator("json", mealSlotInputSchema, invalid("invalid meal slot")),
      async (c) => {
        const slot = await renameMealSlot(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("param").id,
          c.req.valid("json").name,
        );
        if (!slot) return c.json({ error: "meal slot not found" as const }, 404);
        return c.json(slot, 200);
      },
    )
    .delete(
      "/:id",
      idParam,
      zValidator("query", removeMealSlotSchema, invalid("invalid removal")),
      async (c) => {
        const result = await removeMealSlot(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("param").id,
          c.req.valid("query"),
        );
        switch (result.status) {
          case "removed":
            return c.body(null, 204);
          case "not found":
            return c.json({ error: "meal slot not found" as const }, 404);
          case "has planned meals":
            return c.json(
              { error: "meal slot has planned meals" as const, plannedMeals: result.plannedMeals },
              409,
            );
          case "last meal slot":
            return c.json({ error: "last meal slot" as const }, 409);
          default:
            return c.json({ error: "unknown target meal slot" as const }, 400);
        }
      },
    );
}

const slotColumns = {
  id: mealSlots.id,
  name: mealSlots.name,
  defaultName: mealSlots.defaultName,
  position: mealSlots.position,
};

const toMealSlot = (s: {
  id: string;
  name: string | null;
  defaultName: string | null;
  position: number;
}): MealSlot => ({ ...s, defaultName: s.defaultName as DefaultMealSlot | null });

const ofHousehold = (householdId: string, id: string) =>
  and(eq(mealSlots.id, id), eq(mealSlots.householdId, householdId));

/** Adds a Meal Slot named `name` after the Household's last one. */
export async function addMealSlot(db: Db, householdId: string, name: string): Promise<MealSlot> {
  const [last] = await db
    .select({ position: max(mealSlots.position) })
    .from(mealSlots)
    .where(eq(mealSlots.householdId, householdId));
  const [slot] = await db
    .insert(mealSlots)
    .values({ householdId, name, position: (last?.position ?? -1) + 1 })
    .returning(slotColumns);
  if (!slot) throw new Error("A just added Meal Slot was not returned");
  return toMealSlot(slot);
}

/** Renames the Household's Meal Slot; a default one then shows `name` instead of its own. */
export async function renameMealSlot(
  db: Db,
  householdId: string,
  id: string,
  name: string,
): Promise<MealSlot | null> {
  const [slot] = await db
    .update(mealSlots)
    .set({ name })
    .where(ofHousehold(householdId, id))
    .returning(slotColumns);
  return slot ? toMealSlot(slot) : null;
}

/**
 * Puts the Household's Meal Slots in the order of `ids`, which must be all of them.
 * Returns them in the new order, or null when `ids` aren't exactly the Household's Meal Slots.
 */
export async function reorderMealSlots(
  db: Db,
  householdId: string,
  ids: string[],
): Promise<MealSlot[] | null> {
  return db.transaction(async (tx) => {
    const current = await tx
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(eq(mealSlots.householdId, householdId))
      .for("update");
    const known = new Set(current.map((s) => s.id));
    if (ids.length !== known.size || !ids.every((id) => known.has(id))) return null;
    for (const [position, id] of ids.entries()) {
      await tx.update(mealSlots).set({ position }).where(ofHousehold(householdId, id));
    }
    const slots = await tx
      .select(slotColumns)
      .from(mealSlots)
      .where(eq(mealSlots.householdId, householdId))
      .orderBy(asc(mealSlots.position));
    return slots.map(toMealSlot);
  });
}

type RemoveResult =
  | { status: "removed" | "not found" | "last meal slot" | "unknown target" }
  | { status: "has planned meals"; plannedMeals: number };

/**
 * Removes the Household's Meal Slot. Its Planned Meals (on any date) are deleted or moved to the
 * end of the Meal Slot `to` on their date, as the caller chose; without a choice a Meal Slot that
 * has Planned Meals is kept and their number returned, so the app can ask. The last Meal Slot
 * stays, so there is always somewhere to plan.
 */
export async function removeMealSlot(
  db: Db,
  householdId: string,
  id: string,
  choice: { plannedMeals?: "delete" | "move"; to?: string },
): Promise<RemoveResult> {
  return db.transaction(async (tx) => {
    // Lock the Household's Meal Slots so concurrent removals can't remove the last two.
    const slots = await tx
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(eq(mealSlots.householdId, householdId))
      .for("update");
    if (!slots.some((s) => s.id === id)) return { status: "not found" };
    if (slots.length === 1) return { status: "last meal slot" };

    const [planned] = await tx
      .select({ n: count() })
      .from(plannedMeals)
      .where(and(eq(plannedMeals.householdId, householdId), eq(plannedMeals.mealSlotId, id)));
    const n = planned?.n ?? 0;
    if (n > 0 && !choice.plannedMeals) return { status: "has planned meals", plannedMeals: n };

    if (choice.plannedMeals === "move") {
      const to = choice.to;
      if (!to || to === id || !slots.some((s) => s.id === to)) return { status: "unknown target" };
      // After the target's Planned Meals on the same date, keeping their own order.
      await tx
        .update(plannedMeals)
        .set({
          mealSlotId: to,
          // Table names spelled out: the subquery must compare with the outer row's date.
          position: sql`planned_meals.position + coalesce((
            select max(q.position) + 1 from planned_meals q
            where q.meal_slot_id = ${to} and q.date = planned_meals.date
          ), 0)`,
          updatedAt: new Date(),
        })
        .where(and(eq(plannedMeals.householdId, householdId), eq(plannedMeals.mealSlotId, id)));
      // Plan Templates' meals in it move the same way, on their day (ADR 0055).
      await tx
        .update(planTemplateMeals)
        .set({
          mealSlotId: to,
          position: sql`plan_template_meals.position + coalesce((
            select max(q.position) + 1 from plan_template_meals q
            where q.meal_slot_id = ${to} and q.template_id = plan_template_meals.template_id
              and q.day = plan_template_meals.day
          ), 0)`,
        })
        .where(eq(planTemplateMeals.mealSlotId, id));
    }
    // Planned Meals and template meals still in it (the choice was "delete") go with it (ADR 0031).
    const removed = await tx
      .selectDistinct({ date: plannedMeals.date })
      .from(plannedMeals)
      .where(and(eq(plannedMeals.householdId, householdId), eq(plannedMeals.mealSlotId, id)));
    await tx.delete(mealSlots).where(ofHousehold(householdId, id));
    await rebuildShoppingListIfAffected(
      tx,
      householdId,
      removed.map((meal) => meal.date),
    );
    return { status: "removed" };
  });
}
