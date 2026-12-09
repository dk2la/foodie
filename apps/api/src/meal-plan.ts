import { type Db, schema } from "@foodie/db";
import {
  type DefaultMealSlot,
  type Language,
  type MealPlan,
  type MealSlot,
  mealPlanRangeSchema,
  type PlannedMeal,
  type PlannedMealIngredient,
  plannedMealChangeSchema,
  plannedMealInputSchema,
  type Unit,
  type ValidPlannedMealChange,
  type ValidPlannedMealInput,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, eq, gte, inArray, isNull, lt, lte, max, or, type SQL, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { analytics } from "./analytics.js";
import type { CallerEnv } from "./caller.js";
import { recipeVisibleTo } from "./recipe-access.js";
import {
  isUuid,
  productColumns,
  productNameIn,
  productOf,
  requestLanguage,
  type Tx,
} from "./recipes.js";
import { requireDb } from "./require-db.js";
import { rebuildShoppingListIfAffected } from "./shopping-list.js";

const {
  mealSlots,
  plannedMeals,
  products,
  productNames,
  recipeIngredientGroups,
  recipeIngredients,
  recipeTranslations,
  recipes,
} = schema;

/**
 * The caller's Household's Meal Plan. Every query is scoped by `householdId` (ADR 0007).
 * Recipe titles come in the UI language from `Accept-Language` (Catalog Recipes are translated).
 */
export function mealPlanRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get(
      "/",
      zValidator("query", mealPlanRangeSchema, (result, c) => {
        if (!result.success) return c.json({ error: "invalid date range" as const }, 400);
      }),
      async (c) => {
        const { from, to } = c.req.valid("query");
        const language = await requestLanguage(
          requireDb(db),
          c.var.caller.userId,
          c.req.header("accept-language"),
        );
        return c.json(
          await getMealPlan(requireDb(db), c.var.caller.householdId, { from, to }, language),
          200,
        );
      },
    )
    .post(
      "/planned-meals",
      zValidator("json", plannedMealInputSchema, (result, c) => {
        if (!result.success) {
          return c.json(
            { error: "invalid planned meal" as const, issues: result.error.issues },
            400,
          );
        }
      }),
      async (c) => {
        const result = await addPlannedMeal(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("json"),
          await requestLanguage(
            requireDb(db),
            c.var.caller.userId,
            c.req.header("accept-language"),
          ),
        );
        switch (result.status) {
          case "created":
            await analytics.track(c.var.caller.userId, "planned_meal_added", {
              household_id: c.var.caller.householdId,
            });
            return c.json(result.plannedMeal, 201);
          case "exists":
            return c.json(result.plannedMeal, 200);
          case "id taken":
            return c.json({ error: "planned meal id is taken" as const }, 409);
          default:
            return c.json({ error: result.status }, 400);
        }
      },
    )
    .patch(
      "/planned-meals/:id",
      zValidator("json", plannedMealChangeSchema, (result, c) => {
        if (!result.success) {
          return c.json(
            { error: "invalid planned meal change" as const, issues: result.error.issues },
            400,
          );
        }
      }),
      async (c) => {
        const id = c.req.param("id");
        if (!isUuid(id)) return c.json({ error: "not found" as const }, 404);
        const result = await changePlannedMeal(
          requireDb(db),
          c.var.caller.householdId,
          id,
          c.req.valid("json"),
          await requestLanguage(
            requireDb(db),
            c.var.caller.userId,
            c.req.header("accept-language"),
          ),
        );
        switch (result.status) {
          case "changed":
            return c.json(result.plannedMeal, 200);
          case "not found":
            return c.json({ error: "not found" as const }, 404);
          default:
            return c.json({ error: result.status }, 400);
        }
      },
    )
    .delete("/planned-meals/:id", async (c) => {
      const id = c.req.param("id");
      if (isUuid(id)) await removePlannedMeal(requireDb(db), c.var.caller.householdId, id);
      // Removing again (an offline remove replayed) is fine: it is gone either way.
      return c.body(null, 204);
    });
}

/** The Household's Meal Slots and its Planned Meals from `from` to `to`, both inclusive. */
export async function getMealPlan(
  db: Db | Tx,
  householdId: string,
  { from, to }: { from: string; to: string },
  language: Language = "en",
): Promise<MealPlan> {
  const [slots, meals] = await Promise.all([
    db
      .select({
        id: mealSlots.id,
        name: mealSlots.name,
        defaultName: mealSlots.defaultName,
        position: mealSlots.position,
      })
      .from(mealSlots)
      .where(eq(mealSlots.householdId, householdId))
      .orderBy(asc(mealSlots.position), asc(mealSlots.createdAt)),
    selectPlannedMeals(
      db,
      and(
        eq(plannedMeals.householdId, householdId),
        gte(plannedMeals.date, from),
        lte(plannedMeals.date, to),
      ),
      language,
    ),
  ]);
  return {
    mealSlots: slots.map(
      (s): MealSlot => ({ ...s, defaultName: s.defaultName as DefaultMealSlot }),
    ),
    plannedMeals: meals,
  };
}

type AddResult =
  | { status: "created" | "exists"; plannedMeal: PlannedMeal }
  | { status: "id taken" | "unknown meal slot" | "unknown recipe" };

/**
 * Adds a Planned Meal at the end of its Meal Slot on its date. Adding the same `id` again
 * (an offline add replayed) returns the stored one unchanged. The add and the Shopping List
 * rebuild succeed or fail together (ADR 0065).
 */
export function addPlannedMeal(
  db: Db,
  householdId: string,
  input: ValidPlannedMealInput,
  language: Language = "en",
): Promise<AddResult> {
  return db.transaction((tx) => addPlannedMealIn(tx, householdId, input, language));
}

async function addPlannedMealIn(
  db: Tx,
  householdId: string,
  input: ValidPlannedMealInput,
  language: Language,
): Promise<AddResult> {
  const existing = await findPlannedMeal(db, householdId, input.id, language);
  if (existing) return existing;

  const [[slot], [recipe]] = await Promise.all([
    db
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(and(eq(mealSlots.id, input.mealSlotId), eq(mealSlots.householdId, householdId))),
    db
      .select({ servings: recipes.servings })
      .from(recipes)
      .where(and(eq(recipes.id, input.recipeId), recipeVisibleTo(householdId))),
  ]);
  if (!slot) return { status: "unknown meal slot" };
  if (!recipe) return { status: "unknown recipe" };

  const [last] = await db
    .select({ position: max(plannedMeals.position) })
    .from(plannedMeals)
    .where(
      and(
        eq(plannedMeals.householdId, householdId),
        eq(plannedMeals.mealSlotId, input.mealSlotId),
        eq(plannedMeals.date, input.date),
      ),
    );
  const inserted = await db
    .insert(plannedMeals)
    .values({
      id: input.id,
      householdId,
      mealSlotId: input.mealSlotId,
      recipeId: input.recipeId,
      date: input.date,
      servings: input.servings ?? recipe.servings,
      position: (last?.position ?? -1) + 1,
    })
    .onConflictDoNothing({ target: plannedMeals.id })
    .returning({ id: plannedMeals.id });
  // Lost a race with the same add: answer as a replay.
  if (!inserted.length)
    return (await findPlannedMeal(db, householdId, input.id, language)) ?? { status: "id taken" };
  await rebuildShoppingListIfAffected(db, householdId, [input.date]);

  const [plannedMeal] = await selectPlannedMeals(db, eq(plannedMeals.id, input.id), language);
  if (!plannedMeal) throw new Error("A just added Planned Meal was not found");
  return { status: "created", plannedMeal };
}

type ChangeResult =
  | { status: "changed"; plannedMeal: PlannedMeal }
  | { status: "not found" | "unknown meal slot" };

/**
 * Applies an edit made on the device at `changedAt`, unless the Planned Meal already has a later
 * one (last-write-wins per row, ADR 0015, ADR 0044); either way it answers with the stored Planned
 * Meal. A move to another date or Meal Slot puts it at the end there. A `changedAt` in the future
 * (wrong device clock) counts as now. The change and the Shopping List rebuild succeed or fail
 * together (ADR 0065); an edit a later one beat changes nothing, so it doesn't rebuild.
 */
export function changePlannedMeal(
  db: Db,
  householdId: string,
  id: string,
  change: ValidPlannedMealChange,
  language: Language = "en",
): Promise<ChangeResult> {
  return db.transaction((tx) => changePlannedMealIn(tx, householdId, id, change, language));
}

async function changePlannedMealIn(
  db: Tx,
  householdId: string,
  id: string,
  change: ValidPlannedMealChange,
  language: Language,
): Promise<ChangeResult> {
  const [current] = await db
    .select({ date: plannedMeals.date, mealSlotId: plannedMeals.mealSlotId })
    .from(plannedMeals)
    .where(and(eq(plannedMeals.id, id), eq(plannedMeals.householdId, householdId)));
  if (!current) return { status: "not found" };

  const date = change.date ?? current.date;
  const mealSlotId = change.mealSlotId ?? current.mealSlotId;
  if (mealSlotId !== current.mealSlotId) {
    const [slot] = await db
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(and(eq(mealSlots.id, mealSlotId), eq(mealSlots.householdId, householdId)));
    if (!slot) return { status: "unknown meal slot" };
  }

  let position: number | undefined;
  if (date !== current.date || mealSlotId !== current.mealSlotId) {
    const [last] = await db
      .select({ position: max(plannedMeals.position) })
      .from(plannedMeals)
      .where(
        and(
          eq(plannedMeals.householdId, householdId),
          eq(plannedMeals.mealSlotId, mealSlotId),
          eq(plannedMeals.date, date),
        ),
      );
    position = (last?.position ?? -1) + 1;
  }

  const at = new Date(Math.min(new Date(change.changedAt).getTime(), Date.now()));
  const changed = await db
    .update(plannedMeals)
    .set({
      servings: change.servings,
      date,
      mealSlotId,
      position,
      changedAt: at,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(plannedMeals.id, id),
        eq(plannedMeals.householdId, householdId),
        or(isNull(plannedMeals.changedAt), lt(plannedMeals.changedAt, at)),
      ),
    )
    .returning({ id: plannedMeals.id });
  // A later edit won: nothing changed, so the Shopping List needs no rebuild.
  if (changed.length) await rebuildShoppingListIfAffected(db, householdId, [current.date, date]);

  const [plannedMeal] = await selectPlannedMeals(db, eq(plannedMeals.id, id), language);
  // Removed meanwhile.
  if (!plannedMeal) return { status: "not found" };
  return { status: "changed", plannedMeal };
}

/**
 * Removes the Household's Planned Meal; nothing happens if there is none with this id. The remove
 * and the Shopping List rebuild succeed or fail together (ADR 0065).
 */
export function removePlannedMeal(db: Db, householdId: string, id: string): Promise<void> {
  return db.transaction(async (tx) => {
    const removed = await tx
      .delete(plannedMeals)
      .where(and(eq(plannedMeals.id, id), eq(plannedMeals.householdId, householdId)))
      .returning({ date: plannedMeals.date });
    await rebuildShoppingListIfAffected(
      tx,
      householdId,
      removed.map((meal) => meal.date),
    );
  });
}

/** The Planned Meal with this id: the Household's ("exists"), another's ("id taken"), or null. */
async function findPlannedMeal(
  db: Tx,
  householdId: string,
  id: string,
  language: Language,
): Promise<AddResult | null> {
  const [found] = await db
    .select({ householdId: plannedMeals.householdId })
    .from(plannedMeals)
    .where(eq(plannedMeals.id, id));
  if (!found) return null;
  if (found.householdId !== householdId) return { status: "id taken" };
  const [plannedMeal] = await selectPlannedMeals(db, eq(plannedMeals.id, id), language);
  if (!plannedMeal) throw new Error("A Planned Meal vanished while being read");
  return { status: "exists", plannedMeal };
}

/**
 * Planned Meals with their Recipe, titled in `language` (English when untranslated), and its
 * Ingredients with Product facts for Daily Nutrition.
 */
async function selectPlannedMeals(
  db: Db | Tx,
  where: SQL | undefined,
  language: Language,
): Promise<PlannedMeal[]> {
  const rows = await db
    .select({
      id: plannedMeals.id,
      date: plannedMeals.date,
      mealSlotId: plannedMeals.mealSlotId,
      position: plannedMeals.position,
      servings: plannedMeals.servings,
      recipeId: recipes.id,
      recipeTitle: sql<string>`coalesce(${recipeTranslations.title}, ${recipes.title})`,
      recipeServings: recipes.servings,
      recipeTotalMinutes: recipes.totalMinutes,
      recipeIsCatalog: sql<boolean>`${recipes.householdId} is null`,
    })
    .from(plannedMeals)
    .innerJoin(recipes, eq(recipes.id, plannedMeals.recipeId))
    .leftJoin(
      recipeTranslations,
      and(eq(recipeTranslations.recipeId, recipes.id), eq(recipeTranslations.language, language)),
    )
    .where(where)
    .orderBy(
      asc(plannedMeals.date),
      asc(plannedMeals.position),
      asc(plannedMeals.createdAt),
      asc(plannedMeals.id),
    );
  const ingredients = await recipeIngredientsOf(
    db,
    [...new Set(rows.map((r) => r.recipeId))],
    language,
  );
  return rows.map(
    ({ recipeId, recipeTitle, recipeServings, recipeTotalMinutes, recipeIsCatalog, ...meal }) => ({
      ...meal,
      recipe: {
        id: recipeId,
        title: recipeTitle,
        servings: recipeServings,
        totalMinutes: recipeTotalMinutes,
        isCatalog: recipeIsCatalog,
        ingredients: ingredients.get(recipeId) ?? [],
      },
    }),
  );
}

/** Each Recipe's Ingredients in order, named and with Products named in `language`. */
export async function recipeIngredientsOf(
  db: Db | Tx,
  recipeIds: string[],
  language: Language,
): Promise<Map<string, PlannedMealIngredient[]>> {
  const byRecipe = new Map<string, PlannedMealIngredient[]>();
  if (!recipeIds.length) return byRecipe;
  const rows = await db
    .select({
      recipeId: recipeIngredients.recipeId,
      id: recipeIngredients.id,
      name: recipeIngredients.name,
      amount: recipeIngredients.amount,
      unit: recipeIngredients.unit,
      translatedNames: recipeTranslations.ingredients,
      product: productColumns,
    })
    .from(recipeIngredients)
    .innerJoin(recipeIngredientGroups, eq(recipeIngredientGroups.id, recipeIngredients.groupId))
    .leftJoin(products, eq(products.id, recipeIngredients.productId))
    .leftJoin(productNames, productNameIn(language))
    .leftJoin(
      recipeTranslations,
      and(
        eq(recipeTranslations.recipeId, recipeIngredients.recipeId),
        eq(recipeTranslations.language, language),
      ),
    )
    .where(inArray(recipeIngredients.recipeId, recipeIds))
    .orderBy(asc(recipeIngredientGroups.position), asc(recipeIngredients.position));
  for (const { recipeId, id, name, amount, unit, translatedNames, product } of rows) {
    const list = byRecipe.get(recipeId) ?? [];
    list.push({
      name: translatedNames?.[id]?.name ?? name,
      quantity: amount !== null && unit !== null ? { amount, unit: unit as Unit } : null,
      product: productOf(product),
    });
    byRecipe.set(recipeId, list);
  }
  return byRecipe;
}
