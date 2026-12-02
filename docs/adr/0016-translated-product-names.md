# Translated Product names are generated offline, committed, and searched per language

Product names in the nine non-English UI languages (ru, fr, es, zh, pt, de, it, ja, ko) live in their own table, `product_names` (Product, language, name), not in columns on `products`. English stays `products.name`, the USDA name. A separate table keeps Products and their names independent: adding a language is data, not a migration, and work on other Product fields does not touch names.

Names are produced offline, never at request time. `pnpm --filter @foodie/db products:translate` sends the Products that have no name yet to Claude in batches with fixed translation rules (common culinary word, food first, qualifiers after ", ", USDA grouping words such as "Spices," dropped) and writes `packages/db/seed/product-names/<language>.json`, one name per line keyed by FDC id. The files are committed and reviewed like the USDA seed; `products:import` upserts them after the Products. The script only fills gaps, so reviewed names are never overwritten and a failed batch is retried by the next run. It runs in the manual "Translate Products" GitHub Actions workflow with the `ANTHROPIC_API_KEY` secret and opens a PR into develop.

Search takes the UI language. It matches the translated name with that language's Postgres text search configuration (stemming for ru, fr, es, pt, de, it; `simple` for zh, ja, ko), pg_trgm similarity for typos, and a substring match for scripts without spaces, plus the English name, so Products not yet translated stay findable. Each result carries the name in the requested language, falling back to English.

## Consequences

- The first committed names cover about 1,300 everyday Products (all USDA Foundation foods and short SR Legacy names); the remaining ~5,100 USDA Products answer in English until the workflow fills them.
- Changing translation rules does not rewrite existing names; delete the names to regenerate them.
- Chinese, Japanese and Korean have no stemming: a query must be a substring of the name or close to it by trigrams.
