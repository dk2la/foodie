import { likeLiteral, matchingProductIds, schema, TEXT_SEARCH_CONFIGS } from "@foodie/db";
import type { Language } from "@foodie/shared";
import { and, or, type SQL, sql } from "drizzle-orm";

const { recipeIngredients, recipeTranslations, recipes } = schema;

/** Longest search text taken; the rest is ignored. */
export const MAX_SEARCH_LENGTH = 100;
/** Words of a query that count; a longer query is cut. */
const MAX_WORDS = 8;

/**
 * A Recipe search, as conditions on `recipes` that compose with any other filter
 * (`and(..., search.where)`) plus a rank that puts title matches first: 1 when every word
 * matches the title, else 0. Order by it, then by the list's usual order.
 * Run the query inside `withTypoTolerance` from @foodie/db: typo matching uses `<%`.
 */
export type RecipeSearch = { where: SQL; rank: SQL };

/**
 * Matches Recipes whose title (as shown in `language`) or Products match every word of
 * `query`: each word must be found in the title or in one of the Recipe's Ingredients, so
 * "chicken rice" finds a chicken dish with rice. Words match whole, by prefix, with typos
 * (pg_trgm) and as substrings (scripts without spaces); Products match the way Product search
 * does (ADR 0016), and an Ingredient's own name counts only for Ingredients without a Product.
 * Null when the query has no words.
 */
export function recipeSearch(query: string, language: Language): RecipeSearch | null {
  const q = query.slice(0, MAX_SEARCH_LENGTH).trim();
  const words = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_WORDS);
  if (!words.length) return null;
  const title = shownTitle(language);
  const config = TEXT_SEARCH_CONFIGS[language];

  const matches = words.map((word) => {
    const contains = `%${likeLiteral(word)}%`;
    const tsQuery = sql`to_tsquery(${config}::regconfig, ${`${word}:*`})`;
    const products = matchingProductIds(word, language);
    // A stop word ("with", "и") matches every title instead of none (numnode = 0).
    const inTitle = sql`(
      numnode(${tsQuery}) = 0
      or to_tsvector(${config}::regconfig, ${title}) @@ ${tsQuery}
      or ${word} <% ${title}
      or ${title} ilike ${contains}
    )`;
    // An Ingredient with a Product matches through the Product only (named in `language`).
    const inIngredients = sql`exists (
      select 1 from ${recipeIngredients}
      where ${recipeIngredients.recipeId} = ${recipes.id} and (
        (${recipeIngredients.productId} is null and ${recipeIngredients.name} ilike ${contains})
        ${products ? sql`or ${recipeIngredients.productId} in (${products})` : sql``}
      )
    )`;
    return { inTitle, inIngredients };
  });

  return {
    where: and(...matches.map(({ inTitle, inIngredients }) => or(inTitle, inIngredients))) as SQL,
    // Title matches first; the list's own order decides the rest (ADR 0034).
    rank: sql`case when ${and(...matches.map((m) => m.inTitle))} then 1 else 0 end`,
  };
}

/** The Recipe's title in `language`: its translation (Catalog Recipes) or its own title. */
function shownTitle(language: Language): SQL {
  return sql`coalesce((
    select ${recipeTranslations.title} from ${recipeTranslations}
    where ${recipeTranslations.recipeId} = ${recipes.id}
      and ${recipeTranslations.language} = ${language}
  ), ${recipes.title})`;
}
