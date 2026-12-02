# Products come from a committed USDA seed and are searched in Postgres

The Products database is a curated subset of USDA FoodData Central (Foundation and SR Legacy, public domain). A script downloads the datasets and writes `packages/db/seed/usda-products.json`, which is committed; the import upserts that file by FDC id. Imports are therefore repeatable, reviewable in diffs and independent of USDA's servers, and tests run against the same data as production. Curation drops categories that are not cooking ingredients (baby foods, fast food, restaurant meals, breakfast cereals, ready meals), branded items and foods missing any of calories, protein, fat and carbohydrates, and keeps one Product per name, preferring Foundation data.

Search runs in Postgres, not in a separate search engine: full-text search with prefix matching (`onio` finds onions) plus `pg_trgm` word similarity (`brocoli` finds broccoli), ranked by how close the name's head ("Onions" in "Onions, raw") is to the query. Data access is Drizzle with the `postgres` driver, which works with Neon and plain Postgres alike.

## Consequences

- USDA names are English and in USDA style ("Onions, raw"); translations and friendlier names come with the 10-language names.
- Re-running the import overwrites USDA Products with the seed, so hand edits to them must go into the seed or the curation instead.
