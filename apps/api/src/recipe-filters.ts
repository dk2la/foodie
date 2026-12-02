import { type Db, schema } from "@foodie/db";
import { dietsWithin, type RecipeFilters, recipeFiltersQuerySchema } from "@foodie/shared";
import { and, type SQL, sql } from "drizzle-orm";

const { products, recipeIngredients, recipes } = schema;

/**
 * Reads the filters from a request's query parameters (`c.req.queries()`); null when they are
 * invalid. Parameters that are not filters (paging, search) are ignored.
 */
export function parseRecipeFilters(queries: Record<string, string[]>): RecipeFilters | null {
  const query = Object.fromEntries(
    Object.entries(queries).map(([key, values]) => [key, values.length === 1 ? values[0] : values]),
  );
  const parsed = recipeFiltersQuerySchema.safeParse(query);
  return parsed.success ? parsed.data : null;
}

/**
 * The condition on `recipes` that keeps the Recipes passing every filter; undefined for none.
 * Combine it with the list's own conditions (Household, search) using `and`.
 */
export function recipeFiltersWhere(filters: RecipeFilters): SQL | undefined {
  const conditions: SQL[] = [];
  if (filters.tags.length) {
    conditions.push(sql`${recipes.tags} @> ${textArray(filters.tags)}`);
  }
  if (filters.cuisines.length) {
    const cuisines = filters.cuisines.map((c) => c.toLowerCase());
    conditions.push(sql`lower(${recipes.cuisine}) = any(${textArray(cuisines)})`);
  }
  if (filters.maxMinutes !== null) {
    // The same time the list shows: total time, else prep plus cook time.
    conditions.push(
      sql`coalesce(${recipes.totalMinutes}, ${recipes.prepMinutes} + ${recipes.cookMinutes}, ${recipes.prepMinutes}, ${recipes.cookMinutes}) <= ${filters.maxMinutes}`,
    );
  }
  const diets = filters.diet && filters.diet !== "omnivore" ? dietsWithin(filters.diet) : null;
  if (diets || filters.allergens.length) {
    // ADR 0033: an Ingredient with no Product, or a Product whose facts are not derived yet,
    // is unknown, and an unknown Ingredient fails a diet or allergen filter.
    const fails: SQL[] = [sql`${products.id} is null`];
    if (diets) {
      fails.push(
        sql`${products.diet} is null or not (${products.diet} = any(${textArray(diets)}))`,
      );
    }
    if (filters.allergens.length) {
      fails.push(
        sql`${products.allergens} is null or ${products.allergens} && ${textArray(filters.allergens)}`,
      );
    }
    conditions.push(sql`not exists (
      select 1 from ${recipeIngredients}
      left join ${products} on ${products.id} = ${recipeIngredients.productId}
      where ${recipeIngredients.recipeId} = ${recipes.id}
        and (${sql.join(
          fails.map((f) => sql`(${f})`),
          sql` or `,
        )})
    )`);
  }
  return conditions.length ? and(...conditions) : undefined;
}

/** Tags and cuisines of the Recipes matching `where`, for the filter sheet. */
export type RecipeFacets = { tags: string[]; cuisines: string[] };

export async function recipeFacets(db: Db, where: SQL | undefined): Promise<RecipeFacets> {
  const [tags, cuisines] = await Promise.all([
    db
      .selectDistinct({ tag: sql<string>`unnest(${recipes.tags})`.as("tag") })
      .from(recipes)
      .where(where)
      .orderBy(sql`tag`),
    db
      // One spelling per cuisine, whatever the case it was typed in: the first one.
      .select({
        cuisine: sql<string>`(array_agg(${recipes.cuisine} order by ${recipes.createdAt}))[1]`,
      })
      .from(recipes)
      .where(and(where, sql`${recipes.cuisine} is not null`))
      .groupBy(sql`lower(${recipes.cuisine})`)
      .orderBy(sql`lower(${recipes.cuisine})`),
  ]);
  return { tags: tags.map((t) => t.tag), cuisines: cuisines.map((c) => c.cuisine) };
}

function textArray(values: readonly string[]): SQL {
  return sql`array[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::text[]`;
}
