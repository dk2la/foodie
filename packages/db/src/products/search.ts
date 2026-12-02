import type { ProductNutrition, StoreSection } from "@foodie/shared";
import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { Db } from "../client.js";
import { productNames } from "../schema/product-names.js";
import { products } from "../schema/products.js";
import { type Language, TEXT_SEARCH_CONFIGS } from "./languages.js";

/** A found Product: what Nutrition, unit conversion and the Shopping List need from it. */
export interface ProductSearchResult extends ProductNutrition {
  id: string;
  /** The name in the requested language, or the English name when there is no translation. */
  name: string;
  pieceWeightG: number | null;
  densityGPerMl: number | null;
  storeSection: StoreSection;
  pantryStaple: boolean;
}

export interface ProductSearchOptions {
  /** UI language to search and name Products in. Default "en". */
  language?: Language;
  limit?: number;
}

/** pg_trgm word similarity a name needs to match a query with typos ("chiken" ~ "Chicken": 0.5). */
const TYPO_THRESHOLD = 0.4;

/** "red onio" -> "red:* & onio:*", so partial words match by prefix. */
export function toPrefixTsQuery(query: string): string | null {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length ? words.map((w) => `${w}:*`).join(" & ") : null;
}

/** Escapes LIKE wildcards so the query matches literally. */
function likeLiteral(query: string): string {
  return query.replace(/[\\%_]/g, "\\$&");
}

/**
 * How close a name is to the query: word similarity plus, weighted higher, similarity to the
 * name's head (the part before the first comma, as in USDA "Onions, raw").
 */
function closeness(q: string, name: SQLWrapper): SQL {
  return sql`word_similarity(${q}, ${name}) + 2 * similarity(${q}, split_part(${name}, ',', 1))`;
}

/**
 * Finds Products by name in a UI language. Full-text search with prefix matching covers whole
 * and partial words; pg_trgm word similarity covers typos; for translated names a substring
 * match covers scripts without spaces (Chinese, Japanese). English names are searched in every
 * language, so Products without a translation stay findable. Ranking favours names whose head
 * is close to the query, then shorter names, so the generic Product comes before its variants.
 */
export async function searchProducts(
  db: Db,
  query: string,
  { language = "en", limit = 20 }: ProductSearchOptions = {},
): Promise<ProductSearchResult[]> {
  const q = query.trim();
  const tsQuery = toPrefixTsQuery(q);
  if (!tsQuery) return [];
  const englishMatch = sql`${products.searchVector} @@ to_tsquery('english', ${tsQuery}) or ${q} <% ${products.name}`;
  const columns = {
    id: products.id,
    caloriesPer100g: products.caloriesPer100g,
    proteinPer100g: products.proteinPer100g,
    fatPer100g: products.fatPer100g,
    carbsPer100g: products.carbsPer100g,
    pieceWeightG: products.pieceWeightG,
    densityGPerMl: products.densityGPerMl,
    storeSection: products.storeSection,
    pantryStaple: products.pantryStaple,
  };

  return db.transaction(async (tx) => {
    // Transaction-local, so it is safe behind a connection pooler.
    await tx.execute(
      sql`select set_config('pg_trgm.word_similarity_threshold', ${String(TYPO_THRESHOLD)}, true)`,
    );

    if (language === "en") {
      return tx
        .select({ ...columns, name: products.name })
        .from(products)
        .where(englishMatch)
        .orderBy(
          sql`${closeness(q, products.name)} desc`,
          sql`length(${products.name})`,
          products.name,
        )
        .limit(limit);
    }

    const config = TEXT_SEARCH_CONFIGS[language];
    const contains = `%${likeLiteral(q)}%`;
    const startsWith = `${likeLiteral(q)}%`;
    const local = productNames.name;
    const name = sql<string>`coalesce(${local}, ${products.name})`;
    // Each half can use its own GIN indexes; the union keeps the join small.
    const candidates = sql`
      select ${productNames.productId} from ${productNames}
      where ${productNames.language} = ${language} and (
        ${productNames.searchVector} @@ to_tsquery(${config}::regconfig, ${tsQuery})
        or ${q} <% ${local} or ${local} ilike ${contains}
      )
      union
      select ${products.id} from ${products} where ${englishMatch}`;
    // A translated name whose head is the query, starts with it or contains it wins over an
    // English match; this also ranks scripts that pg_trgm may not split into trigrams.
    const localScore = sql`${closeness(q, local)} + case
      when split_part(${local}, ',', 1) ilike ${likeLiteral(q)} then 2
      when ${local} ilike ${startsWith} then 1
      when ${local} ilike ${contains} then 0.5
      else 0 end`;
    return tx
      .select({ ...columns, name })
      .from(products)
      .leftJoin(
        productNames,
        and(eq(productNames.productId, products.id), eq(productNames.language, language)),
      )
      .where(sql`${products.id} in (${candidates})`)
      .orderBy(
        sql`greatest(${localScore}, ${closeness(q, products.name)}) desc`,
        sql`length(${name})`,
        name,
      )
      .limit(limit);
  });
}
