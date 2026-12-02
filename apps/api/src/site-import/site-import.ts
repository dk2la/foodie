import { type Db, schema, searchProducts } from "@foodie/db";
import {
  type ImportDraft,
  type ImportDraftContent,
  type ImportDraftIngredient,
  type ImportDraftSummary,
  type Language,
  parseIngredientLine,
  recipeInputSchema,
  videoPlatformOf,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, desc, eq } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { type AiImportDeps, aiImportRoutes } from "../ai-import/ai-import.js";
import { analytics } from "../analytics.js";
import type { CallerEnv } from "../caller.js";
import { getLanguage } from "../language.js";
import { createRecipe, UnknownProductError } from "../recipes.js";
import { PageFetchError, type PageFetcher } from "./fetch-page.js";
import { readSchemaOrgRecipe, type SchemaOrgRecipe } from "./schema-org.js";

const { importDrafts } = schema;

/**
 * Site Import (free, no Trial Import): a link becomes an Import Draft, and confirming the
 * draft creates a Personal Recipe. Drafts belong to the caller's Household. AI Import from
 * text lives under `/ai` and produces the same drafts.
 */
export function importsRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  fetchPage: PageFetcher,
  aiImport: AiImportDeps,
) {
  return new Hono<CallerEnv>()
    .use(authed)
    .route("/ai", aiImportRoutes(db, aiImport))
    .post("/site", zValidator("json", z.object({ url: z.string().max(2000) })), async (c) => {
      const { householdId, userId } = c.var.caller;
      let page: Awaited<ReturnType<PageFetcher>>;
      try {
        page = await fetchPage(c.req.valid("json").url);
      } catch (error) {
        if (!(error instanceof PageFetchError)) throw error;
        if (error.reason === "invalid-url") return c.json({ error: "invalid url" as const }, 400);
        await analytics.track(userId, "import_finished", { source: "site", outcome: error.reason });
        return c.json({ error: "page unavailable" as const, reason: error.reason }, 422);
      }
      const recipe = readSchemaOrgRecipe(page.html);
      // The app then offers AI Import instead.
      if (!recipe) {
        await analytics.track(userId, "import_finished", { source: "site", outcome: "no_recipe" });
        return c.json({ error: "no recipe found" as const }, 422);
      }

      const language = recipe.language ?? (await getLanguage(need(db), userId)) ?? "en";
      const content = await draftFrom(need(db), recipe, page.url, language);
      const [row] = await need(db)
        .insert(importDrafts)
        .values({ householdId, content })
        .returning();
      if (!row) throw new Error("Import Draft insert returned no row");
      await analytics.track(userId, "import_finished", { source: "site", outcome: "draft" });
      return c.json(toDraft(row), 201);
    })
    .get("/drafts", async (c) => {
      // Drafts stay listed until confirmed or discarded, newest first.
      const rows = await need(db)
        .select()
        .from(importDrafts)
        .where(eq(importDrafts.householdId, c.var.caller.householdId))
        .orderBy(desc(importDrafts.createdAt));
      const drafts: ImportDraftSummary[] = rows.map((row) => ({
        id: row.id,
        title: row.content.title,
        sourceUrl: row.content.source.url,
        createdAt: row.createdAt.toISOString(),
      }));
      return c.json({ drafts }, 200);
    })
    .get("/drafts/:id", async (c) => {
      const row = await findDraft(need(db), c.var.caller.householdId, c.req.param("id"));
      if (!row) return c.json({ error: "not found" as const }, 404);
      return c.json(toDraft(row), 200);
    })
    .delete("/drafts/:id", async (c) => {
      const row = await findDraft(need(db), c.var.caller.householdId, c.req.param("id"));
      if (!row) return c.json({ error: "not found" as const }, 404);
      await need(db).delete(importDrafts).where(eq(importDrafts.id, row.id));
      return c.body(null, 204);
    })
    .post(
      "/drafts/:id/confirm",
      zValidator("json", recipeInputSchema, (result, c) => {
        if (!result.success) {
          return c.json({ error: "invalid recipe" as const, issues: result.error.issues }, 400);
        }
      }),
      async (c) => {
        const { householdId } = c.var.caller;
        const row = await findDraft(need(db), householdId, c.req.param("id"));
        if (!row) return c.json({ error: "not found" as const }, 404);
        const input = c.req.valid("json");
        // The Source link is where the draft came from; the user may correct the author.
        const source = {
          url: row.content.source.url,
          author: input.source ? input.source.author : row.content.source.author,
        };
        try {
          const recipe = await createRecipe(
            need(db),
            householdId,
            { ...input, source },
            // A new Recipe has no photo yet.
            { language: "en", photos: null },
          );
          await need(db).delete(importDrafts).where(eq(importDrafts.id, row.id));
          await analytics.track(c.var.caller.userId, "recipe_created", {
            household_id: householdId,
            source: source.url ? (videoPlatformOf(source.url) ?? "site") : "text",
          });
          return c.json(recipe, 201);
        } catch (error) {
          if (error instanceof UnknownProductError) {
            return c.json({ error: "unknown product" as const }, 400);
          }
          throw error;
        }
      },
    );
}

/** `authed` answers 503 before any handler runs when there is no database. */
function need(db: Db | null): Db {
  if (!db) throw new Error("database is not configured");
  return db;
}

type DraftRow = typeof importDrafts.$inferSelect;

async function findDraft(db: Db, householdId: string, id: string): Promise<DraftRow | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await db
    .select()
    .from(importDrafts)
    .where(and(eq(importDrafts.id, id), eq(importDrafts.householdId, householdId)));
  return row ?? null;
}

function toDraft(row: DraftRow): ImportDraft {
  return { ...row.content, id: row.id, createdAt: row.createdAt.toISOString() };
}

/** Parses each Ingredient line and matches its name to a Product; unmatched lines stay free text. */
async function draftFrom(
  db: Db,
  recipe: SchemaOrgRecipe,
  url: string,
  language: Language,
): Promise<ImportDraftContent> {
  const ingredients: ImportDraftContent["ingredientGroups"][number]["ingredients"] = [];
  for (const [index, line] of recipe.ingredients.entries()) {
    const parsed = parseIngredientLine(line);
    ingredients.push({
      key: `i${index + 1}`,
      line,
      ...parsed,
      ...(await matchProduct(db, parsed.name, language)),
    });
  }
  return {
    source: { url, author: recipe.author },
    title: recipe.title,
    description: recipe.description,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    totalMinutes: recipe.totalMinutes,
    cuisine: recipe.cuisine,
    ingredientGroups: ingredients.length ? [{ name: null, ingredients }] : [],
    steps: recipe.steps.map((text) => ({ text, timerSeconds: null, ingredientKeys: [] })),
  };
}

/**
 * The Product an Ingredient name matches, with the same search as manual entry, in `language`;
 * nulls when nothing matches and the Ingredient stays unmatched (ADR 0005).
 */
export async function matchProduct(
  db: Db,
  name: string,
  language: Language,
): Promise<Pick<ImportDraftIngredient, "productId" | "productName">> {
  const [product] = await searchProducts(db, name, { language, limit: 1 });
  return { productId: product?.id ?? null, productName: product?.name ?? null };
}
