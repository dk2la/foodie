import { type Db, schema } from "@foodie/db";
import type { RecipeSummary } from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { CallerEnv } from "./caller.js";
import { type PhotoStore, photoUrls } from "./photos.js";
import { isCatalogRecipe } from "./recipe-access.js";
import { isUuid, requestLanguage, type Shown } from "./recipes.js";
import { requireDb } from "./require-db.js";

const { favorites, recipeTranslations, recipes } = schema;

const favoriteEdit = z.object({
  favorite: z.boolean(),
  changedAt: z.iso.datetime({ offset: true }),
});

/**
 * The caller's Household's Favorites: Catalog Recipes it marked, which stay unchanged (ADR 0038).
 * Toggling is last-write-wins by device time, so it can be queued offline (ADR 0015).
 */
export function favoritesRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  photos: PhotoStore | null,
) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const language = await requestLanguage(
        requireDb(db),
        c.var.caller.userId,
        c.req.header("accept-language"),
      );
      return c.json(
        {
          recipes: await listFavorites(requireDb(db), c.var.caller.householdId, {
            language,
            photos,
          }),
        },
        200,
      );
    })
    .put(
      "/:recipeId",
      zValidator("json", favoriteEdit, (result, c) => {
        if (!result.success) return c.json({ error: "invalid favorite" as const }, 400);
      }),
      async (c) => {
        const recipeId = c.req.param("recipeId");
        const { favorite, changedAt } = c.req.valid("json");
        const saved = isUuid(recipeId)
          ? await saveFavorite(
              requireDb(db),
              c.var.caller.householdId,
              recipeId,
              favorite,
              new Date(changedAt),
            )
          : null;
        if (saved === null) return c.json({ error: "not found" as const }, 404);
        return c.json({ favorite: saved }, 200);
      },
    );
}

/**
 * The Household's Favorites, latest first, titled in `language` (English when untranslated),
 * with photo URLs from `photos`.
 */
export async function listFavorites(
  db: Db,
  householdId: string,
  { language, photos }: Shown,
): Promise<RecipeSummary[]> {
  const rows = await db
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
    .from(favorites)
    .innerJoin(recipes, eq(recipes.id, favorites.recipeId))
    .leftJoin(
      recipeTranslations,
      and(eq(recipeTranslations.recipeId, recipes.id), eq(recipeTranslations.language, language)),
    )
    .where(and(eq(favorites.householdId, householdId), eq(favorites.favorite, true)))
    .orderBy(desc(favorites.changedAt), desc(recipes.id));
  return rows.map(({ photoKey, ...r }) => ({
    ...r,
    photo: photoUrls(photos, photoKey),
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Marks or unmarks a Catalog Recipe as the Household's Favorite as of `changedAt` on the device;
 * an edit older than the stored one changes nothing, and a future `changedAt` counts as now.
 * Returns whether it is a Favorite afterwards, or null when no such Catalog Recipe exists.
 */
export async function saveFavorite(
  db: Db,
  householdId: string,
  recipeId: string,
  favorite: boolean,
  changedAt: Date,
): Promise<boolean | null> {
  const [catalogRecipe] = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(eq(recipes.id, recipeId), isCatalogRecipe));
  if (!catalogRecipe) return null;

  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  await db
    .insert(favorites)
    .values({ householdId, recipeId, favorite, changedAt: at })
    .onConflictDoUpdate({
      target: [favorites.householdId, favorites.recipeId],
      set: { favorite, changedAt: at },
      setWhere: lt(favorites.changedAt, at),
    });
  const [row] = await db
    .select({ favorite: favorites.favorite })
    .from(favorites)
    .where(and(eq(favorites.householdId, householdId), eq(favorites.recipeId, recipeId)));
  return row?.favorite ?? false;
}
