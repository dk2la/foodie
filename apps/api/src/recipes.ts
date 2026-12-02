import { type Db, schema, withTypoTolerance } from "@foodie/db";
import {
  type Difficulty,
  isLanguage,
  LANGUAGES,
  type Language,
  NO_RECIPE_FILTERS,
  type Recipe,
  type RecipeFilters,
  type RecipeProduct,
  type RecipeSummary,
  recipeInputSchema,
  type Unit,
  type ValidRecipeInput,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AiBudgetError, AiFailedError, type AiGateway, AiQuotaError } from "./ai.js";
import { analytics } from "./analytics.js";
import type { CallerEnv } from "./caller.js";
import { getLanguage } from "./language.js";
import {
  InvalidPhotoError,
  MAX_PHOTO_BYTES,
  type PhotoStore,
  photoObjectKeys,
  photoUrls,
  storePhoto,
} from "./photos.js";
import { isCatalogRecipe } from "./recipe-access.js";
import { parseRecipeFilters, recipeFacets, recipeFiltersWhere } from "./recipe-filters.js";
import { recipeSearch } from "./recipe-search.js";
import { translateRecipe } from "./recipe-translation.js";
import { requireDb } from "./require-db.js";
import { rebuildShoppingListIfAffected } from "./shopping-list.js";

const {
  productNames,
  products,
  plannedMeals,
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

/** How a Recipe is shown: Product names in `language`, photo URLs from `photos`. */
export type Shown = { language: Language; photos: PhotoStore | null };

/**
 * Personal Recipes of the caller's Household. Every query is scoped by `householdId`.
 * Photos go to `photos`; without it photo uploads answer 503 and Recipes show no photo.
 */
export function recipesRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  translation: TranslationDeps,
  photos: PhotoStore | null,
) {
  const shownAs = async (c: Context<CallerEnv>): Promise<Shown> => ({
    language: await requestLanguage(
      requireDb(db),
      c.var.caller.userId,
      c.req.header("accept-language"),
    ),
    photos,
  });

  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      // Plain text keeps the typed client's list response type unchanged.
      const filters = parseRecipeFilters(c.req.queries());
      if (!filters) return c.text("invalid filters", 400);
      const q = c.req.query("q");
      const list = await listRecipes(requireDb(db), c.var.caller.householdId, photos, {
        q,
        filters,
        language: q
          ? await requestLanguage(
              requireDb(db),
              c.var.caller.userId,
              c.req.header("accept-language"),
            )
          : "en",
      });
      return c.json({ recipes: list }, 200);
    })
    .get("/facets", async (c) => {
      // Tags and cuisines to offer in the filter sheet.
      const own = eq(recipes.householdId, c.var.caller.householdId);
      return c.json(await recipeFacets(requireDb(db), own), 200);
    })
    .post("/", validRecipe, async (c) => {
      try {
        const recipe = await createRecipe(
          requireDb(db),
          c.var.caller.householdId,
          c.req.valid("json"),
          await shownAs(c),
        );
        await analytics.track(c.var.caller.userId, "recipe_created", {
          household_id: c.var.caller.householdId,
          source: "manual",
        });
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
        ? await getRecipe(requireDb(db), c.var.caller.householdId, id, await shownAs(c))
        : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      return c.json(recipe, 200);
    })
    .put("/:id", validRecipe, async (c) => {
      const id = c.req.param("id");
      try {
        const recipe = isUuid(id)
          ? await updateRecipe(
              requireDb(db),
              c.var.caller.householdId,
              id,
              c.req.valid("json"),
              await shownAs(c),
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
      const recipe = isUuid(id)
        ? await getRecipe(requireDb(db), householdId, id, { language: "en", photos: null })
        : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      if (!translation.ai) return c.json({ error: "ai is not configured" as const }, 503);
      const { language } = c.req.valid("json");
      try {
        const input = await translateRecipe(translation.ai, userId, recipe, language);
        return c.json(await createRecipe(requireDb(db), householdId, input, await shownAs(c)), 201);
      } catch (error) {
        if (error instanceof AiBudgetError)
          return c.json({ error: "ai_unavailable" as const }, 503);
        if (error instanceof AiQuotaError) {
          const retryAfterSeconds = error.retryAfterSeconds;
          return c.json({ error: "quota_exceeded" as const, retryAfterSeconds }, 429, {
            "Retry-After": String(retryAfterSeconds),
          });
        }
        if (!(error instanceof AiFailedError)) throw error;
        Sentry.captureException(error);
        return c.json({ error: "translation failed" as const }, 502);
      }
    })
    .delete("/:id", async (c) => {
      const id = c.req.param("id");
      const deleted =
        isUuid(id) && (await deleteRecipe(requireDb(db), c.var.caller.householdId, id, photos));
      if (!deleted) return c.json({ error: "not found" as const }, 404);
      return c.body(null, 204);
    })
    .put(
      "/:id/photo",
      bodyLimit({
        maxSize: MAX_PHOTO_BYTES,
        onError: (c) => c.json({ error: "photo too large" as const }, 413),
      }),
      async (c) => {
        if (!photos) return c.json({ error: "photos are not configured" as const }, 503);
        const id = c.req.param("id");
        const body = await c.req.parseBody().catch(() => null);
        const file = body?.photo;
        if (!(file instanceof File)) return c.json({ error: "photo is missing" as const }, 400);
        try {
          const recipe = isUuid(id)
            ? await setRecipePhoto(
                requireDb(db),
                c.var.caller.householdId,
                id,
                new Uint8Array(await file.arrayBuffer()),
                { ...(await shownAs(c)), photos },
              )
            : null;
          if (!recipe) return c.json({ error: "not found" as const }, 404);
          return c.json(recipe, 200);
        } catch (error) {
          if (error instanceof InvalidPhotoError) {
            return c.json({ error: "invalid photo" as const }, 400);
          }
          throw error;
        }
      },
    )
    .delete("/:id/photo", async (c) => {
      if (!photos) return c.json({ error: "photos are not configured" as const }, 503);
      const id = c.req.param("id");
      const recipe = isUuid(id)
        ? await removeRecipePhoto(requireDb(db), c.var.caller.householdId, id, {
            ...(await shownAs(c)),
            photos,
          })
        : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      return c.json(recipe, 200);
    });
}

export const validRecipe = zValidator("json", recipeInputSchema, (result, c) => {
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

/**
 * The Household's Personal Recipes, newest first. With a search query `q`, only matching
 * Recipes, title matches first; Products are matched by their names in `language`. With
 * `filters`, only Recipes passing them (`recipeFiltersWhere`).
 */
export async function listRecipes(
  db: Db,
  householdId: string,
  photos: PhotoStore | null,
  {
    q,
    language = "en",
    filters = NO_RECIPE_FILTERS,
  }: { q?: string; language?: Language; filters?: RecipeFilters } = {},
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
        photoKey: recipes.photoKey,
        createdAt: recipes.createdAt,
      })
      .from(recipes)
      .where(and(eq(recipes.householdId, householdId), search?.where, recipeFiltersWhere(filters)))
      .orderBy(
        ...(search ? [sql`${search.rank} desc`] : []),
        desc(recipes.createdAt),
        desc(recipes.id),
      ),
  );
  return rows.map(({ photoKey, ...r }) => ({
    ...r,
    photo: photoUrls(photos, photoKey),
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Saves a Personal Recipe for the Household and returns it as `getRecipe` would;
 * `forkedFromId` makes it a Fork (ADR 0050).
 */
export async function createRecipe(
  db: Db,
  householdId: string,
  input: ValidRecipeInput,
  shown: Shown,
  { forkedFromId }: { forkedFromId?: string } = {},
): Promise<Recipe> {
  const recipeId = await db.transaction(async (tx) => {
    await checkProducts(tx, input);
    return (await insertRecipe(tx, householdId, input, { forkedFromId })).id;
  });

  const recipe = await getRecipe(db, householdId, recipeId, shown);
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
  shown: Shown,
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
  return updated ? getRecipe(db, householdId, id, shown) : null;
}

/**
 * Deletes the Household's Recipe with everything in it, its photo files included;
 * false if it has no such Recipe.
 */
export async function deleteRecipe(
  db: Db,
  householdId: string,
  id: string,
  photos: PhotoStore | null,
): Promise<boolean> {
  const deleted = await db.transaction(async (tx) => {
    // Its Planned Meals go with it (FK cascade), so the Shopping List is rebuilt (ADR 0065).
    const planned = await tx
      .selectDistinct({ date: plannedMeals.date })
      .from(plannedMeals)
      .where(and(eq(plannedMeals.recipeId, id), eq(plannedMeals.householdId, householdId)));
    const [row] = await tx
      .delete(recipes)
      .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
      .returning({ photoKey: recipes.photoKey });
    if (row) {
      await rebuildShoppingListIfAffected(
        tx,
        householdId,
        planned.map((p) => p.date),
      );
    }
    return row;
  });
  if (!deleted) return false;
  if (deleted.photoKey) await photos?.delete(photoObjectKeys(deleted.photoKey));
  return true;
}

/**
 * Stores `bytes` as the Recipe's photo and deletes the files of the photo it replaces.
 * Null if the Household has no such Recipe; throws InvalidPhotoError for non-images.
 */
export async function setRecipePhoto(
  db: Db,
  householdId: string,
  id: string,
  bytes: Uint8Array,
  shown: Shown & { photos: PhotoStore },
): Promise<Recipe | null> {
  const { photos } = shown;
  const old = await currentPhotoKey(db, householdId, id);
  if (old === undefined) return null;
  const photoKey = await storePhoto(photos, id, bytes);
  const [updated] = await db
    .update(recipes)
    .set({ photoKey, updatedAt: sql`now()` })
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .returning({ id: recipes.id });
  if (!updated) {
    // Deleted meanwhile: the new files belong to nothing.
    await photos.delete(photoObjectKeys(photoKey));
    return null;
  }
  if (old) await photos.delete(photoObjectKeys(old));
  return getRecipe(db, householdId, id, shown);
}

/** Removes the Recipe's photo and its files. Null if the Household has no such Recipe. */
export async function removeRecipePhoto(
  db: Db,
  householdId: string,
  id: string,
  shown: Shown & { photos: PhotoStore },
): Promise<Recipe | null> {
  const old = await currentPhotoKey(db, householdId, id);
  if (old === undefined) return null;
  if (old) {
    await db
      .update(recipes)
      .set({ photoKey: null, updatedAt: sql`now()` })
      .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)));
    await shown.photos.delete(photoObjectKeys(old));
  }
  return getRecipe(db, householdId, id, shown);
}

/** The Recipe's photo key: null without a photo, undefined without such a Recipe. */
async function currentPhotoKey(
  db: Db,
  householdId: string,
  id: string,
): Promise<string | null | undefined> {
  const [row] = await db
    .select({ photoKey: recipes.photoKey })
    .from(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)));
  return row ? row.photoKey : undefined;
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
 * Recipe when it is null. `id` fixes its id; `forkedFromId` marks a Fork (ADR 0050).
 * Products are not checked here.
 */
export async function insertRecipe(
  tx: Tx,
  householdId: string | null,
  input: ValidRecipeInput,
  { id, forkedFromId }: { id?: string; forkedFromId?: string } = {},
): Promise<InsertedRecipe> {
  const [recipe] = await tx
    .insert(recipes)
    .values({ id, householdId, forkedFromId, ...recipeColumns(input) })
    .returning({ id: recipes.id });
  if (!recipe) throw new Error("Recipe insert returned no row");
  return { id: recipe.id, ...(await insertContents(tx, recipe.id, input)) };
}

export async function checkProducts(tx: Tx, input: ValidRecipeInput): Promise<void> {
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
 * Matched Products come with their facts and their name in `shown.language`; the photo's
 * URLs come from `shown.photos`.
 */
export function getRecipe(
  db: Db,
  householdId: string,
  id: string,
  shown: Shown,
): Promise<Recipe | null> {
  return readRecipe(db, and(eq(recipes.id, id), eq(recipes.householdId, householdId)), shown);
}

/**
 * The Catalog Recipe in `shown.language` (English where it has no translation) with photo URLs
 * from `shown.photos`, or null.
 */
export function getCatalogRecipe(
  db: Db,
  id: string,
  shown: Shown = { language: "en", photos: null },
): Promise<Recipe | null> {
  return readRecipe(db, and(eq(recipes.id, id), isCatalogRecipe), shown);
}

/**
 * The one Recipe matching `where`, with its text in `shown.language` where it has a translation
 * (only Catalog Recipes do) and its matched Products named in `shown.language`.
 */
async function readRecipe(db: Db, where: SQL | undefined, shown: Shown): Promise<Recipe | null> {
  const [found] = await db
    .select({ recipe: recipes, translation: recipeTranslations })
    .from(recipes)
    .leftJoin(
      recipeTranslations,
      and(
        eq(recipeTranslations.recipeId, recipes.id),
        eq(recipeTranslations.language, shown.language),
      ),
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
        product: productColumns,
      })
      .from(recipeIngredients)
      .leftJoin(products, eq(products.id, recipeIngredients.productId))
      .leftJoin(productNames, productNameIn(shown.language))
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
    photo: photoUrls(shown.photos, recipe.photoKey),
    createdAt: recipe.createdAt.toISOString(),
    updatedAt: recipe.updatedAt.toISOString(),
  };
}

/**
 * An Ingredient's Product as RecipeProduct columns, for a query that left-joins `products` and
 * `productNames` (on `productNameIn`); read the row with `productOf`.
 */
export const productColumns = {
  id: products.id,
  name: sql<string>`coalesce(${productNames.name}, ${products.name})`,
  caloriesPer100g: products.caloriesPer100g,
  proteinPer100g: products.proteinPer100g,
  fatPer100g: products.fatPer100g,
  carbsPer100g: products.carbsPer100g,
  pieceWeightG: products.pieceWeightG,
  densityGPerMl: products.densityGPerMl,
};

/** Joins a Product's name in `language` (English `products.name` when untranslated). */
export function productNameIn(language: Language): SQL | undefined {
  return and(eq(productNames.productId, products.id), eq(productNames.language, language));
}

type JoinedProduct = { [K in keyof RecipeProduct]: RecipeProduct[K] | null } | null;

/** A left-joined Product row, or null when the Ingredient has none. */
export function productOf(row: JoinedProduct): RecipeProduct | null {
  return row?.id ? (row as RecipeProduct) : null;
}
