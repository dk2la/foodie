import { type Db, schema } from "@foodie/db";
import {
  type AppliedPlanTemplate,
  addDays,
  applyPlanTemplateSchema,
  daysBetween,
  type PlanTemplate,
  type PlanTemplateApplyMode,
  renamePlanTemplateSchema,
  savePlanTemplateSchema,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, count, eq, gte, lte, max } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CallerEnv } from "./caller.js";
import { requireDb } from "./require-db.js";
import { rebuildShoppingListIfAffected } from "./shopping-list.js";

const { planTemplates, planTemplateMeals, plannedMeals } = schema;

const idParam = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "plan template not found" as const }, 404);
});

const invalid = <T extends string>(error: T) =>
  ((result, c) => {
    if (!result.success) return c.json({ error, issues: result.error.issues }, 400);
  }) satisfies Parameters<typeof zValidator>[2];

/**
 * The caller's Household's Plan Templates (ADR 0055): save a date range of the Meal Plan, list,
 * rename, delete, and apply one from a start date. Online only, like Meal Slot edits.
 * Every query is scoped by `householdId` (ADR 0007).
 */
export function planTemplateRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) =>
      c.json(
        { planTemplates: await listPlanTemplates(requireDb(db), c.var.caller.householdId) },
        200,
      ),
    )
    .post(
      "/",
      zValidator("json", savePlanTemplateSchema, invalid("invalid plan template")),
      async (c) => {
        const template = await savePlanTemplate(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("json"),
        );
        if (!template) return c.json({ error: "nothing planned" as const }, 400);
        return c.json(template, 201);
      },
    )
    .patch(
      "/:id",
      idParam,
      zValidator("json", renamePlanTemplateSchema, invalid("invalid plan template")),
      async (c) => {
        const template = await renamePlanTemplate(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("param").id,
          c.req.valid("json").name,
        );
        if (!template) return c.json({ error: "plan template not found" as const }, 404);
        return c.json(template, 200);
      },
    )
    .delete("/:id", idParam, async (c) => {
      await deletePlanTemplate(requireDb(db), c.var.caller.householdId, c.req.valid("param").id);
      // Deleting again is fine: it is gone either way.
      return c.body(null, 204);
    })
    .post(
      "/:id/apply",
      idParam,
      zValidator("json", applyPlanTemplateSchema, invalid("invalid application")),
      async (c) => {
        const applied = await applyPlanTemplate(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("param").id,
          c.req.valid("json"),
        );
        if (!applied) return c.json({ error: "plan template not found" as const }, 404);
        return c.json(applied, 200);
      },
    );
}

const ofHousehold = (householdId: string, id: string) =>
  and(eq(planTemplates.id, id), eq(planTemplates.householdId, householdId));

/** The Household's Plan Templates by name. */
export async function listPlanTemplates(db: Db, householdId: string): Promise<PlanTemplate[]> {
  return db
    .select({
      id: planTemplates.id,
      name: planTemplates.name,
      days: planTemplates.days,
      meals: count(planTemplateMeals.id),
    })
    .from(planTemplates)
    .leftJoin(planTemplateMeals, eq(planTemplateMeals.templateId, planTemplates.id))
    .where(eq(planTemplates.householdId, householdId))
    .groupBy(planTemplates.id)
    .orderBy(asc(planTemplates.name), asc(planTemplates.createdAt));
}

async function findPlanTemplate(
  db: Db,
  householdId: string,
  id: string,
): Promise<PlanTemplate | null> {
  const [template] = (await listPlanTemplates(db, householdId)).filter((t) => t.id === id);
  return template ?? null;
}

/**
 * Saves the Household's Planned Meals from `from` to `to` as a Plan Template named `name`: each
 * keeps its Meal Slot, Recipe, Servings and order, and its date becomes a day counted from `from`.
 * Returns null, saving nothing, when nothing is planned in the range.
 */
export async function savePlanTemplate(
  db: Db,
  householdId: string,
  { name, from, to }: { name: string; from: string; to: string },
): Promise<PlanTemplate | null> {
  return db.transaction(async (tx) => {
    const meals = await tx
      .select({
        date: plannedMeals.date,
        mealSlotId: plannedMeals.mealSlotId,
        recipeId: plannedMeals.recipeId,
        servings: plannedMeals.servings,
        position: plannedMeals.position,
      })
      .from(plannedMeals)
      .where(
        and(
          eq(plannedMeals.householdId, householdId),
          gte(plannedMeals.date, from),
          lte(plannedMeals.date, to),
        ),
      );
    if (!meals.length) return null;

    const [template] = await tx
      .insert(planTemplates)
      .values({ householdId, name, days: daysBetween(from, to) + 1 })
      .returning({ id: planTemplates.id, name: planTemplates.name, days: planTemplates.days });
    if (!template) throw new Error("A just saved Plan Template was not returned");
    await tx.insert(planTemplateMeals).values(
      meals.map(({ date, ...meal }) => ({
        ...meal,
        templateId: template.id,
        day: daysBetween(from, date),
      })),
    );
    return { ...template, meals: meals.length };
  });
}

/** Renames the Household's Plan Template; null when it has none with this id. */
export async function renamePlanTemplate(
  db: Db,
  householdId: string,
  id: string,
  name: string,
): Promise<PlanTemplate | null> {
  const [renamed] = await db
    .update(planTemplates)
    .set({ name })
    .where(ofHousehold(householdId, id))
    .returning({ id: planTemplates.id });
  return renamed ? findPlanTemplate(db, householdId, id) : null;
}

/** Deletes the Household's Plan Template; nothing happens if there is none with this id. */
export async function deletePlanTemplate(db: Db, householdId: string, id: string): Promise<void> {
  await db.delete(planTemplates).where(ofHousehold(householdId, id));
}

/**
 * Plans the template's meals from `start`: its first day lands on `start`. With "replace" the
 * Planned Meals already on those days (in every Meal Slot) are removed first; with "add" they stay
 * and the template's meals follow them in each Meal Slot. Returns the dates it covered, or null
 * when the Household has no Plan Template with this id.
 */
export async function applyPlanTemplate(
  db: Db,
  householdId: string,
  id: string,
  { start, mode }: { start: string; mode: PlanTemplateApplyMode },
): Promise<AppliedPlanTemplate | null> {
  return db.transaction(async (tx) => {
    const [template] = await tx
      .select({ days: planTemplates.days })
      .from(planTemplates)
      .where(ofHousehold(householdId, id));
    if (!template) return null;
    const from = start;
    const to = addDays(start, template.days - 1);
    const inRange = and(
      eq(plannedMeals.householdId, householdId),
      gte(plannedMeals.date, from),
      lte(plannedMeals.date, to),
    );

    const meals = await tx
      .select({
        day: planTemplateMeals.day,
        mealSlotId: planTemplateMeals.mealSlotId,
        recipeId: planTemplateMeals.recipeId,
        servings: planTemplateMeals.servings,
      })
      .from(planTemplateMeals)
      .where(eq(planTemplateMeals.templateId, id))
      .orderBy(asc(planTemplateMeals.day), asc(planTemplateMeals.position));

    if (mode === "replace") await tx.delete(plannedMeals).where(inRange);

    // The next free position in each Meal Slot and date, after what is already planned there.
    const next = new Map<string, number>();
    const slotDay = (mealSlotId: string, date: string) => `${mealSlotId}/${date}`;
    if (mode === "add") {
      const last = await tx
        .select({
          mealSlotId: plannedMeals.mealSlotId,
          date: plannedMeals.date,
          position: max(plannedMeals.position),
        })
        .from(plannedMeals)
        .where(inRange)
        .groupBy(plannedMeals.mealSlotId, plannedMeals.date);
      for (const { mealSlotId, date, position } of last) {
        next.set(slotDay(mealSlotId, date), (position ?? -1) + 1);
      }
    }

    const rows = meals.map(({ day, mealSlotId, recipeId, servings }) => {
      const date = addDays(start, day);
      const key = slotDay(mealSlotId, date);
      const position = next.get(key) ?? 0;
      next.set(key, position + 1);
      return {
        id: crypto.randomUUID(),
        householdId,
        mealSlotId,
        recipeId,
        date,
        servings,
        position,
      };
    });
    if (rows.length) await tx.insert(plannedMeals).values(rows);
    await rebuildShoppingListIfAffected(
      tx,
      householdId,
      Array.from({ length: template.days }, (_, day) => addDays(start, day)),
    );
    return { from, to, added: rows.length };
  });
}
