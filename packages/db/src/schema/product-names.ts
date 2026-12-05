import { sql } from "drizzle-orm";
import { customType, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { products } from "./products.js";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/**
 * A Product's name in one UI language other than English (English is `products.name`).
 * Filled from the committed translations in seed/product-names/.
 */
export const productNames = pgTable(
  "product_names",
  {
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** UI language code: ru, fr, es, zh, pt, de, it, ja, ko. */
    language: text().notNull(),
    name: text().notNull(),
    // Keep in step with TEXT_SEARCH_CONFIGS in products/languages.ts.
    searchVector: tsvector().generatedAlwaysAs(
      sql`to_tsvector(case language when 'ru' then 'russian'::regconfig when 'fr' then 'french'::regconfig when 'es' then 'spanish'::regconfig when 'pt' then 'portuguese'::regconfig when 'de' then 'german'::regconfig when 'it' then 'italian'::regconfig else 'simple'::regconfig end, name)`,
    ),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.language] }),
    index("product_names_search_vector_idx").using("gin", t.searchVector),
    index("product_names_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
  ],
);
