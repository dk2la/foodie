import { type Db, schema } from "@foodie/db";
import {
  type DefaultMealSlot,
  type Language,
  type MealPlan,
  type MealSlot,
  mealPlanRangeSchema,
  type PlannedMeal,
  type PlannedMealIngredient,
  plannedMealInputSchema,
  type Unit,
  type ValidPlannedMealInput,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, asc, eq, gte, inArray, isNull, lte, max, or, type SQL, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import type { CallerEnv } from "./caller.js";
import { need, productColumns, productNameIn, productOf, requestLanguage } from "./recipes.js";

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
          need(db),
          c.var.caller.userId,
          c.req.header("accept-language"),
        );
        return c.json(
          await getMealPlan(need(db), c.var.caller.householdId, { from, to }, language),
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
          need(db),
          c.var.caller.householdId,
          c.req.valid("json"),
          await requestLanguage(need(db), c.var.caller.userId, c.req.header("accept-language")),
        );
        switch (result.status) {
          case "created":
            return c.json(result.plannedMeal, 201);
          case "exists":
            return c.json(result.plannedMeal, 200);
          case "id taken":
            return c.json({ error: "planned meal id is taken" as const }, 409);
          default:
            return c.json({ error: result.status }, 400);
        }
      },
    );
}

/** The Household's Meal Slots and its Planned Meals from `from` to `to`, both inclusive. */
export async function getMealPlan(
  db: Db,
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
 * (an offline add replayed) returns the stored one unchanged.
 */
export async function addPlannedMeal(
  db: Db,
  householdId: string,
  input: ValidPlannedMealInput,
  language: Language = "en",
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

  const [plannedMeal] = await selectPlannedMeals(db, eq(plannedMeals.id, input.id), language);
  if (!plannedMeal) throw new Error("A just added Planned Meal was not found");
  return { status: "created", plannedMeal };
}

/** The Planned Meal with this id: the Household's ("exists"), another's ("id taken"), or null. */
async function findPlannedMeal(
  db: Db,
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
 * Recipes a Household may plan: its Personal Recipes and Catalog Recipes, which belong to no
 * Household (ADR 0027).
 */
function recipeVisibleTo(householdId: string): SQL | undefined {
  return or(eq(recipes.householdId, householdId), isNull(recipes.householdId));
}

/**
 * Planned Meals with their Recipe, titled in `language` (English when untranslated), and its
 * Ingredients with Product facts for Daily Nutrition.
 */
async function selectPlannedMeals(
  db: Db,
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
  db: Db,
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
