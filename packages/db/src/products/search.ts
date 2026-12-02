import type { ProductNutrition, StoreSection } from "@foodie/shared";
import { sql } from "drizzle-orm";
import type { Db } from "../client.js";
import { products } from "../schema/products.js";

/** A found Product: what Nutrition, unit conversion and the Shopping List need from it. */
export interface ProductSearchResult extends ProductNutrition {
  id: string;
  name: string;
  pieceWeightG: number | null;
  densityGPerMl: number | null;
  storeSection: StoreSection;
  pantryStaple: boolean;
}

/** pg_trgm word similarity a name needs to match a query with typos ("chiken" ~ "Chicken": 0.5). */
const TYPO_THRESHOLD = 0.4;

/** "red onio" -> "red:* & onio:*", so partial words match by prefix. */
export function toPrefixTsQuery(query: string): string | null {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length ? words.map((w) => `${w}:*`).join(" & ") : null;
}

/**
 * Finds Products by name. Full-text search with prefix matching covers whole and partial
 * words; pg_trgm word similarity covers typos. Ranking favours names whose head (the part
 * before the first comma, as in USDA "Onions, raw") is close to the query, then shorter
 * names, so the generic Product comes before its variants.
 */
export async function searchProducts(
  db: Db,
  query: string,
  limit = 20,
): Promise<ProductSearchResult[]> {
  const q = query.trim();
  const tsQuery = toPrefixTsQuery(q);
  if (!tsQuery) return [];
  const head = sql`split_part(${products.name}, ',', 1)`;
  return db.transaction(async (tx) => {
    // Transaction-local, so it is safe behind a connection pooler.
    await tx.execute(
      sql`select set_config('pg_trgm.word_similarity_threshold', ${String(TYPO_THRESHOLD)}, true)`,
    );
    return tx
      .select({
        id: products.id,
        name: products.name,
        caloriesPer100g: products.caloriesPer100g,
        proteinPer100g: products.proteinPer100g,
        fatPer100g: products.fatPer100g,
        carbsPer100g: products.carbsPer100g,
        pieceWeightG: products.pieceWeightG,
        densityGPerMl: products.densityGPerMl,
        storeSection: products.storeSection,
        pantryStaple: products.pantryStaple,
      })
      .from(products)
      .where(
        sql`${products.searchVector} @@ to_tsquery('english', ${tsQuery}) or ${q} <% ${products.name}`,
      )
      .orderBy(
        sql`word_similarity(${q}, ${products.name}) + 2 * similarity(${q}, ${head}) desc`,
        sql`length(${products.name})`,
        products.name,
      )
      .limit(limit);
  });
}
