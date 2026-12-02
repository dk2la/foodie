import { type Db, schema, withTypoTolerance } from "@foodie/db";
import {
  type Difficulty,
  isLanguage,
  LANGUAGES,
  type Language,
  type Recipe,
  type RecipeProduct,
  type RecipeSummary,
  recipeInputSchema,
  type Unit,
  type ValidRecipeInput,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AiFailedError, type AiGateway } from "./ai.js";
import type { CallerEnv } from "./caller.js";
import { getLanguage } from "./language.js";
import { recipeSearch } from "./recipe-search.js";
import { translateRecipe } from "./recipe-translation.js";

const {
  productNames,
  products,
  recipeIngredientGroups,
  recipeIngredients,
  recipeSteps,
  recipeTranslations,
  recipes,
} = schema;

/** A Recipe names a Product that does not exist. */
export class UnknownProductError extends Error {}

/** What the Pro route `POST /recipes/:id/translation` needs. */
export type TranslationDeps = {
  /** `proGuard(...)("recipe-translation")`. */
  requirePro: MiddlewareHandler<CallerEnv>;
  /** Null without OPENROUTER_API_KEY: the route answers 503. */
  ai: AiGateway | null;
};

/** Personal Recipes of the caller's Household. Every query is scoped by `householdId`. */
export function recipesRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  translation: TranslationDeps,
) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const q = c.req.query("q");
      const list = await listRecipes(need(db), c.var.caller.householdId, {
        q,
        language: q
          ? await requestLanguage(need(db), c.var.caller.userId, c.req.header("accept-language"))
          : "en",
      });
      return c.json({ recipes: list }, 200);
    })
    .post("/", validRecipe, async (c) => {
      try {
        const recipe = await createRecipe(
          need(db),
          c.var.caller.householdId,
          c.req.valid("json"),
          await requestLanguage(need(db), c.var.caller.userId, c.req.header("accept-language")),
        );
        return c.json(recipe, 201);
      } catch (error) {
        if (error instanceof UnknownProductError) {
          return c.json({ error: "unknown product" as const }, 400);
        }
        throw error;
      }
    })
    .get("/:id", async (c) => {
      const id = c.req.param("id");
      const recipe = isUuid(id)
        ? await getRecipe(
            need(db),
            c.var.caller.householdId,
            id,
            await requestLanguage(need(db), c.var.caller.userId, c.req.header("accept-language")),
          )
        : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      return c.json(recipe, 200);
    })
    .put("/:id", validRecipe, async (c) => {
      const id = c.req.param("id");
      try {
        const recipe = isUuid(id)
          ? await updateRecipe(
              need(db),
              c.var.caller.householdId,
              id,
              c.req.valid("json"),
              await requestLanguage(need(db), c.var.caller.userId, c.req.header("accept-language")),
            )
          : null;
        if (!recipe) return c.json({ error: "not found" as const }, 404);
        return c.json(recipe, 200);
      } catch (error) {
        if (error instanceof UnknownProductError) {
          return c.json({ error: "unknown product" as const }, 400);
        }
        throw error;
      }
    })
    .post("/:id/translation", translation.requirePro, validLanguage, async (c) => {
      // Translates a Personal Recipe and saves the translation as a new Personal Recipe.
      const id = c.req.param("id");
      const { householdId, userId } = c.var.caller;
      const recipe = isUuid(id) ? await getRecipe(need(db), householdId, id) : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      if (!translation.ai) return c.json({ error: "ai is not configured" as const }, 503);
      const { language } = c.req.valid("json");
      try {
        const input = await translateRecipe(translation.ai, userId, recipe, language);
        const shown = await requestLanguage(need(db), userId, c.req.header("accept-language"));
        return c.json(await createRecipe(need(db), householdId, input, shown), 201);
      } catch (error) {
        if (!(error instanceof AiFailedError)) throw error;
        Sentry.captureException(error);
        return c.json({ error: "translation failed" as const }, 502);
      }
    })
    .delete("/:id", async (c) => {
      const id = c.req.param("id");
      const deleted = isUuid(id) && (await deleteRecipe(need(db), c.var.caller.householdId, id));
      if (!deleted) return c.json({ error: "not found" as const }, 404);
      return c.body(null, 204);
    });
}

const validRecipe = zValidator("json", recipeInputSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: "invalid recipe" as const, issues: result.error.issues }, 400);
  }
});

const validLanguage = zValidator("json", z.object({ language: z.enum(LANGUAGES) }), (result, c) => {
  if (!result.success) return c.json({ error: "invalid language" as const }, 400);
});

export function isUuid(id: string): boolean {
  return z.uuid().safeParse(id).success;
}

/**
 * The language to answer in (Product names, Catalog Recipe text): the app's UI language from
 * `Accept-Language` when it is supported ("ru", "pt-BR"; only the first tag counts), else the
 * User's saved language, else English.
 */
export async function requestLanguage(
  db: Db,
  userId: string,
  acceptLanguage: string | undefined,
): Promise<Language> {
  const requested = acceptLanguage?.split(/[,;-]/)[0]?.trim().toLowerCase();
  if (isLanguage(requested)) return requested;
  return (await getLanguage(db, userId)) ?? "en";
}

/** `authed` answers 503 before any handler runs when there is no database. */
export function need(db: Db | null): Db {
  if (!db) throw new Error("database is not configured");
  return db;
}

/**
 * The Household's Personal Recipes, newest first. With a search query `q`, only matching
 * Recipes, title matches first; Products are matched by their names in `language`.
 */
export async function listRecipes(
  db: Db,
  householdId: string,
  { q, language = "en" }: { q?: string; language?: Language } = {},
): Promise<RecipeSummary[]> {
  const search = q ? recipeSearch(q, language) : null;
  const rows = await withTypoTolerance(db, (tx) =>
    tx
      .select({
        id: recipes.id,
        title: recipes.title,
        servings: recipes.servings,
        prepMinutes: recipes.prepMinutes,
        cookMinutes: recipes.cookMinutes,
        totalMinutes: recipes.totalMinutes,
        createdAt: recipes.createdAt,
      })
      .from(recipes)
      .where(and(eq(recipes.householdId, householdId), search?.where))
      .orderBy(
        ...(search ? [sql`${search.rank} desc`] : []),
        desc(recipes.createdAt),
        desc(recipes.id),
      ),
  );
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Saves a Personal Recipe for the Household and returns it as `getRecipe` would. */
export async function createRecipe(
  db: Db,
  householdId: string,
  input: ValidRecipeInput,
  language: Language = "en",
): Promise<Recipe> {
  const recipeId = await db.transaction(async (tx) => {
    await checkProducts(tx, input);
    return (await insertRecipe(tx, householdId, input)).id;
  });

  const recipe = await getRecipe(db, householdId, recipeId, language);
  if (!recipe) throw new Error("A just created Recipe was not found");
  return recipe;
}

/**
 * Replaces every part of the Household's Recipe with `input`, keeping its id, in one
 * transaction (ADR 0019). Ingredients and Steps get new ids. Null if it has no such Recipe.
 */
export async function updateRecipe(
  db: Db,
  householdId: string,
  id: string,
  input: ValidRecipeInput,
  language: Language = "en",
): Promise<Recipe | null> {
  const updated = await db.transaction(async (tx) => {
    await checkProducts(tx, input);
    const [recipe] = await tx
      .update(recipes)
      .set({ ...recipeColumns(input), updatedAt: sql`now()` })
      .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
      .returning({ id: recipes.id });
    if (!recipe) return false;
    // Ingredients cascade from their groups.
    await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, id));
    await tx.delete(recipeIngredientGroups).where(eq(recipeIngredientGroups.recipeId, id));
    await insertContents(tx, id, input);
    return true;
  });
  return updated ? getRecipe(db, householdId, id, language) : null;
}

/** Deletes the Household's Recipe with everything in it; false if it has no such Recipe. */
export async function deleteRecipe(db: Db, householdId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .returning({ id: recipes.id });
  return deleted.length > 0;
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Row ids of a just inserted Recipe's parts, for attaching translations (ADR 0027). */
export type InsertedRecipe = {
  id: string;
  /** Ingredient Group ids by position. */
  groupIds: string[];
  /** Ingredient ids by the input's keys. */
  ingredientIds: Map<string, string>;
  /** Step ids by position. */
  stepIds: string[];
};

/**
 * Inserts a Recipe with everything in it: a Personal Recipe of `householdId`, or a Catalog
 * Recipe when it is null. Products are not checked here.
 */
export async function insertRecipe(
  tx: Tx,
  householdId: string | null,
  input: ValidRecipeInput,
  id?: string,
): Promise<InsertedRecipe> {
  const [recipe] = await tx
    .insert(recipes)
    .values({ id, householdId, ...recipeColumns(input) })
    .returning({ id: recipes.id });
  if (!recipe) throw new Error("Recipe insert returned no row");
  return { id: recipe.id, ...(await insertContents(tx, recipe.id, input)) };
}

async function checkProducts(tx: Tx, input: ValidRecipeInput): Promise<void> {
  const productIds = [
    ...new Set(
      input.ingredientGroups.flatMap((g) =>
        g.ingredients.flatMap((i) => (i.productId ? [i.productId] : [])),
      ),
    ),
  ];
  if (!productIds.length) return;
  const found = await tx
    .select({ id: products.id })
    .from(products)
    .where(inArray(products.id, productIds));
  if (found.length !== productIds.length) throw new UnknownProductError();
}

function recipeColumns(input: ValidRecipeInput) {
  return {
    title: input.title,
    description: input.description,
    servings: input.servings,
    prepMinutes: input.prepMinutes,
    cookMinutes: input.cookMinutes,
    totalMinutes: input.totalMinutes,
    difficulty: input.difficulty,
    cuisine: input.cuisine,
    tags: input.tags,
    sourceUrl: input.source?.url ?? null,
    sourceAuthor: input.source?.author ?? null,
  };
}

/** Inserts the Recipe's Ingredient Groups, Ingredients and Steps; returns their ids. */
async function insertContents(
  tx: Tx,
  recipeId: string,
  input: ValidRecipeInput,
): Promise<Omit<InsertedRecipe, "id">> {
  const groups = await tx
    .insert(recipeIngredientGroups)
    .values(
      input.ingredientGroups.map((g, position) => ({
        recipeId,
        position,
        name: g.name,
      })),
    )
    .returning({ id: recipeIngredientGroups.id, position: recipeIngredientGroups.position });
  const groupIds = new Map(groups.map((g) => [g.position, g.id]));

  // Steps link Ingredients by the input's keys; the rows get ids, so map keys to ids.
  const ingredientIds = new Map<string, string>();
  const ingredientRows = input.ingredientGroups.flatMap((g, groupPosition) =>
    g.ingredients.map((i, position) => {
      const id = crypto.randomUUID();
      ingredientIds.set(i.key, id);
      return {
        id,
        recipeId,
        groupId: groupIds.get(groupPosition) as string,
        position,
        name: i.name,
        productId: i.productId,
        amount: i.quantity?.amount ?? null,
        unit: i.quantity?.unit ?? null,
        note: i.note,
      };
    }),
  );
  await tx.insert(recipeIngredients).values(ingredientRows);

  const steps = await tx
    .insert(recipeSteps)
    .values(
      input.steps.map((s, position) => ({
        recipeId,
        position,
        text: s.text,
        timerSeconds: s.timerSeconds,
        // The schema guarantees every key names an Ingredient of this Recipe.
        ingredientIds: s.ingredientKeys.map((key) => ingredientIds.get(key) as string),
      })),
    )
    .returning({ id: recipeSteps.id, position: recipeSteps.position });

  return { groupIds: byPosition(groups), ingredientIds, stepIds: byPosition(steps) };
}

function byPosition(rows: { id: string; position: number }[]): string[] {
  return [...rows].sort((a, b) => a.position - b.position).map((r) => r.id);
}

/**
 * The Household's Recipe with everything in it, or null if it has no such Recipe.
 * Matched Products come with their facts and their name in `language`.
 */
export function getRecipe(
  db: Db,
  householdId: string,
  id: string,
  language: Language = "en",
): Promise<Recipe | null> {
  return readRecipe(db, and(eq(recipes.id, id), eq(recipes.householdId, householdId)), language);
}

/** The Catalog Recipe in `language` (English where it has no translation), or null. */
export function getCatalogRecipe(
  db: Db,
  id: string,
  language: Language = "en",
): Promise<Recipe | null> {
  return readRecipe(db, and(eq(recipes.id, id), isNull(recipes.householdId)), language);
}

/**
 * The one Recipe matching `where`, with its text in `language` where it has a translation
 * (only Catalog Recipes do) and its matched Products named in `language`.
 */
async function readRecipe(
  db: Db,
  where: SQL | undefined,
  language: Language,
): Promise<Recipe | null> {
  const [found] = await db
    .select({ recipe: recipes, translation: recipeTranslations })
    .from(recipes)
    .leftJoin(
      recipeTranslations,
      and(eq(recipeTranslations.recipeId, recipes.id), eq(recipeTranslations.language, language)),
    )
    .where(where);
  if (!found) return null;
  const { recipe, translation } = found;
  const id = recipe.id;

  const [groups, ingredients, steps] = await Promise.all([
    db
      .select()
      .from(recipeIngredientGroups)
      .where(eq(recipeIngredientGroups.recipeId, id))
      .orderBy(asc(recipeIngredientGroups.position)),
    db
      .select({
        ingredient: recipeIngredients,
        product: {
          id: products.id,
          name: sql<string>`coalesce(${productNames.name}, ${products.name})`,
          caloriesPer100g: products.caloriesPer100g,
          proteinPer100g: products.proteinPer100g,
          fatPer100g: products.fatPer100g,
          carbsPer100g: products.carbsPer100g,
          pieceWeightG: products.pieceWeightG,
          densityGPerMl: products.densityGPerMl,
        },
      })
      .from(recipeIngredients)
      .leftJoin(products, eq(products.id, recipeIngredients.productId))
      .leftJoin(
        productNames,
        and(eq(productNames.productId, products.id), eq(productNames.language, language)),
      )
      .where(eq(recipeIngredients.recipeId, id))
      .orderBy(asc(recipeIngredients.position)),
    db
      .select()
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, id))
      .orderBy(asc(recipeSteps.position)),
  ]);

  return {
    id: recipe.id,
    title: translation?.title ?? recipe.title,
    description: translation?.description ?? recipe.description,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    totalMinutes: recipe.totalMinutes,
    difficulty: recipe.difficulty as Difficulty | null,
    cuisine: recipe.cuisine,
    tags: recipe.tags,
    source:
      recipe.sourceUrl || recipe.sourceAuthor
        ? { url: recipe.sourceUrl, author: recipe.sourceAuthor }
        : null,
    ingredientGroups: groups.map((g) => ({
      id: g.id,
      name: translation?.groupNames[g.id] ?? g.name,
      ingredients: ingredients
        .filter(({ ingredient: i }) => i.groupId === g.id)
        .map(({ ingredient: i, product }) => {
          const translated = translation?.ingredients[i.id];
          return {
            id: i.id,
            name: translated?.name ?? i.name,
            productId: i.productId,
            product: productOf(product),
            quantity:
              i.amount !== null && i.unit !== null
                ? { amount: i.amount, unit: i.unit as Unit }
                : null,
            note: translated ? translated.note : i.note,
          };
        }),
    })),
    steps: steps.map((s) => ({
      id: s.id,
      text: translation?.steps[s.id] ?? s.text,
      timerSeconds: s.timerSeconds,
      ingredientIds: s.ingredientIds,
    })),
    createdAt: recipe.createdAt.toISOString(),
    updatedAt: recipe.updatedAt.toISOString(),
  };
}

type JoinedProduct = { [K in keyof RecipeProduct]: RecipeProduct[K] | null } | null;

/** A left-joined Product row, or null when the Ingredient has none. */
function productOf(row: JoinedProduct): RecipeProduct | null {
  return row?.id ? (row as RecipeProduct) : null;
}
