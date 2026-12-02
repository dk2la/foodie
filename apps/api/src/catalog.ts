import { type Db, schema, withTypoTolerance } from "@foodie/db";
import {
  isLanguage,
  type Language,
  NO_RECIPE_FILTERS,
  type RecipeFilters,
  type RecipeInput,
  type RecipeSummary,
  recipeInputSchema,
} from "@foodie/shared";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import type { CallerEnv } from "./caller.js";
import type { CatalogPhotos } from "./catalog-photos.js";
import { type CatalogTexts, catalogTexts, textsHash } from "./catalog-translation.js";
import { type PhotoStore, photoUrls } from "./photos.js";
import { isCatalogRecipe } from "./recipe-access.js";
import { parseRecipeFilters, recipeFacets, recipeFiltersWhere } from "./recipe-filters.js";
import { recipeSearch } from "./recipe-search.js";
import {
  createRecipe,
  getCatalogRecipe,
  type InsertedRecipe,
  insertRecipe,
  isUuid,
  requestLanguage,
  type Shown,
  type Tx,
  UnknownProductError,
  validRecipe,
} from "./recipes.js";
import { requireDb } from "./require-db.js";

const {
  products,
  recipeIngredientGroups,
  recipeIngredients,
  recipeSteps,
  recipeTranslations,
  recipes,
} = schema;

export const CATALOG_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

/**
 * Catalog Recipes: shared, read-only, in the caller's UI language (ADR 0027). There is no
 * route that writes them; the catalog is filled offline (`addCatalogRecipes`). Photo URLs come
 * from `photos`; without it Catalog Recipes show no photo. A Fork copies one into the caller's
 * Household (ADR 0050).
 */
export function catalogRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  photos: PhotoStore | null,
) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      // Plain text keeps the typed client's list response type unchanged.
      const filters = parseRecipeFilters(c.req.queries());
      if (!filters) return c.text("invalid filters", 400);
      const offset = Math.max(Math.trunc(Number(c.req.query("offset"))) || 0, 0);
      const limit = Math.min(
        Math.max(Math.trunc(Number(c.req.query("limit"))) || CATALOG_PAGE_SIZE, 1),
        MAX_PAGE_SIZE,
      );
      const language = await requestLanguage(
        requireDb(db),
        c.var.caller.userId,
        c.req.header("accept-language"),
      );
      const q = c.req.query("q");
      return c.json(
        await listCatalog(requireDb(db), { language, photos }, { offset, limit, q, filters }),
        200,
      );
    })
    .get("/facets", async (c) => {
      // Tags and cuisines to offer in the filter sheet.
      return c.json(await recipeFacets(requireDb(db), isCatalogRecipe), 200);
    })
    .get("/:id", async (c) => {
      const id = c.req.param("id");
      const recipe = isUuid(id)
        ? await getCatalogRecipe(requireDb(db), id, {
            language: await requestLanguage(
              requireDb(db),
              c.var.caller.userId,
              c.req.header("accept-language"),
            ),
            photos,
          })
        : null;
      if (!recipe) return c.json({ error: "not found" as const }, 404);
      return c.json(recipe, 200);
    })
    .post("/:id/fork", validRecipe, async (c) => {
      // Saving the edit form opened on a Catalog Recipe: the body is the edited copy (ADR 0050).
      const id = c.req.param("id");
      const { householdId, userId } = c.var.caller;
      if (!isUuid(id) || !(await catalogRecipeExists(requireDb(db), id))) {
        return c.json({ error: "not found" as const }, 404);
      }
      try {
        const language = await requestLanguage(
          requireDb(db),
          userId,
          c.req.header("accept-language"),
        );
        // A new Fork has no photo: the Catalog Recipe's files stay its own.
        const fork = await createRecipe(
          requireDb(db),
          householdId,
          c.req.valid("json"),
          { language, photos: null },
          { forkedFromId: id },
        );
        return c.json(fork, 201);
      } catch (error) {
        if (error instanceof UnknownProductError) {
          return c.json({ error: "unknown product" as const }, 400);
        }
        throw error;
      }
    });
}

async function catalogRecipeExists(db: Db, id: string): Promise<boolean> {
  const [found] = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(eq(recipes.id, id), isCatalogRecipe));
  return found !== undefined;
}

/**
 * What the site's Recipe Link page shows to people without the app (ADR 0033): only the title,
 * with no session, to any origin. Catalog Recipes are public; Personal Recipes are never served.
 */
export function catalogLinkRoutes(db: Db | null) {
  return new Hono().use(cors({ origin: "*", allowMethods: ["GET"] })).get("/:id", async (c) => {
    if (!db) return c.json({ error: "database is not configured" as const }, 503);
    const id = c.req.param("id");
    const requested = c.req.header("accept-language")?.split(/[,;-]/)[0]?.trim().toLowerCase();
    const language: Language = isLanguage(requested) ? requested : "en";
    const [found] = isUuid(id)
      ? await db
          .select({
            id: recipes.id,
            title: sql<string>`coalesce(${recipeTranslations.title}, ${recipes.title})`,
          })
          .from(recipes)
          .leftJoin(
            recipeTranslations,
            and(
              eq(recipeTranslations.recipeId, recipes.id),
              eq(recipeTranslations.language, language),
            ),
          )
          .where(and(eq(recipes.id, id), isCatalogRecipe))
      : [];
    if (!found) return c.json({ error: "not found" as const }, 404);
    return c.json(found, 200);
  });
}

export type CatalogPage = {
  recipes: RecipeSummary[];
  /** Pass as `offset` for the next page; null on the last one. */
  nextOffset: number | null;
};

/**
 * One page of Catalog Recipes, newest first, titled in `language` (English when untranslated),
 * with photo URLs from `photos`. With a search query `q`, only matching Recipes, title matches
 * first (`recipeSearch`); with `filters`, only Recipes passing them (`recipeFiltersWhere`).
 */
export async function listCatalog(
  db: Db,
  { language, photos }: Shown,
  {
    offset,
    limit,
    q,
    filters = NO_RECIPE_FILTERS,
  }: { offset: number; limit: number; q?: string; filters?: RecipeFilters },
): Promise<CatalogPage> {
  const search = q ? recipeSearch(q, language) : null;
  const rows = await withTypoTolerance(db, (tx) =>
    tx
      .select({
        id: recipes.id,
        title: sql<string>`coalesce(${recipeTranslations.title}, ${recipes.title})`,
        servings: recipes.servings,
        prepMinutes: recipes.prepMinutes,
        cookMinutes: recipes.cookMinutes,
        totalMinutes: recipes.totalMinutes,
        photoKey: recipes.photoKey,
        createdAt: recipes.createdAt,
      })
      .from(recipes)
      .leftJoin(
        recipeTranslations,
        and(eq(recipeTranslations.recipeId, recipes.id), eq(recipeTranslations.language, language)),
      )
      .where(and(isCatalogRecipe, search?.where, recipeFiltersWhere(filters)))
      .orderBy(
        ...(search ? [sql`${search.rank} desc`] : []),
        desc(recipes.createdAt),
        asc(recipes.id),
      )
      .offset(offset)
      // One extra row tells whether there is a next page.
      .limit(limit + 1),
  );
  return {
    recipes: rows.slice(0, limit).map(({ photoKey, ...r }) => ({
      ...r,
      photo: photoUrls(photos, photoKey),
      createdAt: r.createdAt.toISOString(),
    })),
    nextOffset: rows.length > limit ? offset + limit : null,
  };
}

type SeedIngredient = RecipeInput["ingredientGroups"][number]["ingredients"][number] & {
  /** USDA FoodData Central id of the Product; left unmatched when it is not imported. */
  fdcId?: number;
};

/** A Catalog Recipe as written by hand or generated: English text plus translations. */
export type CatalogRecipeSeed = {
  /** Fixed id, so adding the same seed twice does nothing. */
  id: string;
  recipe: Omit<RecipeInput, "ingredientGroups"> & {
    ingredientGroups: { name?: string | null; ingredients: SeedIngredient[] }[];
  };
  translations: Partial<Record<Exclude<Language, "en">, CatalogTranslationSeed>>;
};

/** A Catalog Recipe's text in one language; anything left out shows in English. */
export type CatalogTranslationSeed = {
  /**
   * Hash of the English it was translated from (`textsHash`); when the English changes, the
   * translation is outdated and `catalog:translate` makes it again (ADR 0046).
   */
  source?: string;
  title: string;
  description?: string;
  /** Ingredient Group names by position. */
  groupNames?: (string | null)[];
  /** By Ingredient key. */
  ingredients?: Record<string, { name: string; note?: string | null }>;
  /** Step texts by position. */
  steps?: string[];
};

/**
 * Adds the Catalog Recipes that are not there yet and writes the translations of all of them,
 * so translations added to the seed later reach Recipes seeded before (ADR 0046). An existing
 * Recipe's own rows are never changed; when its English differs from the seed, its translations
 * are left alone too, because they are keyed by its rows. Returns how many Recipes were added.
 */
export async function addCatalogRecipes(db: Db, seeds: CatalogRecipeSeed[]): Promise<number> {
  const fdcIds = [
    ...new Set(
      seeds.flatMap((s) =>
        s.recipe.ingredientGroups.flatMap((g) => g.ingredients.flatMap((i) => i.fdcId ?? [])),
      ),
    ),
  ];
  const productIds = new Map(
    fdcIds.length
      ? (
          await db
            .select({ id: products.id, fdcId: products.fdcId })
            .from(products)
            .where(inArray(products.fdcId, fdcIds))
        ).map((p) => [p.fdcId, p.id])
      : [],
  );

  let added = 0;
  for (const seed of seeds) {
    const input = recipeInputSchema.parse({
      ...seed.recipe,
      ingredientGroups: seed.recipe.ingredientGroups.map((g) => ({
        ...g,
        ingredients: g.ingredients.map(({ fdcId, ...i }) => ({
          ...i,
          productId: (fdcId && productIds.get(fdcId)) ?? null,
        })),
      })),
    });

    const inserted = await db.transaction(async (tx) => {
      const existing = await seededRecipe(tx, seed);
      if (existing === "different") return false;
      const ids = existing ?? (await insertRecipe(tx, null, input, { id: seed.id }));
      const translations = Object.entries(seed.translations);
      if (translations.length) {
        await tx
          .insert(recipeTranslations)
          .values(
            translations.map(([language, t]) => ({
              recipeId: ids.id,
              language,
              title: t.title,
              description: t.description ?? input.description,
              groupNames: byId(ids.groupIds, t.groupNames ?? []),
              ingredients: Object.fromEntries(
                Object.entries(t.ingredients ?? {}).flatMap(([key, { name, note }]) => {
                  const id = ids.ingredientIds.get(key);
                  if (!id) throw new Error(`${seed.id}: ${language} translates unknown "${key}"`);
                  return [[id, { name, note: note ?? null }]];
                }),
              ),
              steps: byId(ids.stepIds, t.steps ?? []),
            })),
          )
          .onConflictDoUpdate({
            target: [recipeTranslations.recipeId, recipeTranslations.language],
            set: {
              title: sql`excluded.title`,
              description: sql`excluded.description`,
              groupNames: sql`excluded.group_names`,
              ingredients: sql`excluded.ingredients`,
              steps: sql`excluded.steps`,
            },
          });
      }
      return !existing;
    });
    if (inserted) added++;
  }
  return added;
}

/**
 * The row ids of a seed's Recipe already in the database, with Ingredients keyed by the seed's
 * keys; null when it is not there, "different" when its English is not the seed's.
 */
async function seededRecipe(
  tx: Tx,
  seed: CatalogRecipeSeed,
): Promise<InsertedRecipe | "different" | null> {
  const [recipe] = await tx
    .select({ title: recipes.title, description: recipes.description })
    .from(recipes)
    .where(eq(recipes.id, seed.id));
  if (!recipe) return null;

  const groups = await tx
    .select({ id: recipeIngredientGroups.id, name: recipeIngredientGroups.name })
    .from(recipeIngredientGroups)
    .where(eq(recipeIngredientGroups.recipeId, seed.id))
    .orderBy(asc(recipeIngredientGroups.position));
  const ingredients = await tx
    .select({
      id: recipeIngredients.id,
      groupId: recipeIngredients.groupId,
      name: recipeIngredients.name,
      note: recipeIngredients.note,
    })
    .from(recipeIngredients)
    .where(eq(recipeIngredients.recipeId, seed.id))
    .orderBy(asc(recipeIngredients.position));
  const steps = await tx
    .select({ id: recipeSteps.id, text: recipeSteps.text })
    .from(recipeSteps)
    .where(eq(recipeSteps.recipeId, seed.id))
    .orderBy(asc(recipeSteps.position));

  const seedKeys = seed.recipe.ingredientGroups.map((g) => g.ingredients.map((i) => i.key));
  const rows = groups.map((g, position) => ({
    ...g,
    ingredients: ingredients
      .filter((i) => i.groupId === g.id)
      .map((i, j) => ({ ...i, key: seedKeys[position]?.[j] ?? "" })),
  }));
  const english: CatalogTexts = {
    title: recipe.title,
    description: recipe.description,
    ingredientGroups: rows.map((g) => ({
      name: g.name,
      ingredients: g.ingredients.map(({ key, name, note }) => ({ key, name, note })),
    })),
    steps: steps.map((s) => s.text),
  };
  if (textsHash(english) !== textsHash(catalogTexts(seed.recipe))) return "different";
  return {
    id: seed.id,
    groupIds: rows.map((g) => g.id),
    ingredientIds: new Map(rows.flatMap((g) => g.ingredients.map((i) => [i.key, i.id] as const))),
    stepIds: steps.map((s) => s.id),
  };
}

/**
 * Points each Catalog Recipe at its photo from the manifest (ADR 0039). Idempotent: only
 * Recipes whose photo changed are updated; ids not in the database are skipped. Returns how
 * many were updated.
 */
export async function linkCatalogPhotos(db: Db, photos: CatalogPhotos): Promise<number> {
  let linked = 0;
  for (const [id, { photoKey }] of Object.entries(photos)) {
    const updated = await db
      .update(recipes)
      .set({ photoKey })
      .where(
        and(
          eq(recipes.id, id),
          isCatalogRecipe,
          sql`${recipes.photoKey} is distinct from ${photoKey}`,
        ),
      )
      .returning({ id: recipes.id });
    linked += updated.length;
  }
  return linked;
}

/** Pairs texts given by position with the row ids at those positions, skipping nulls. */
function byId(ids: string[], texts: (string | null)[]): Record<string, string> {
  if (texts.length > ids.length) throw new Error("More translated parts than the Recipe has");
  return Object.fromEntries(
    texts.flatMap((text, position) => (text ? [[ids[position] as string, text]] : [])),
  );
}
