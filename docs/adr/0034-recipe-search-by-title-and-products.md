# Recipe search matches every word against the title or the Products, in Postgres

`GET /catalog` and `GET /recipes` take `?q=`. Recipe search runs in Postgres like Product search (ADR 0011, ADR 0016), with no search index of its own: the Catalog is small and a Household's Personal Recipes are few.

The query is split into words, and a Recipe matches when every word is found either in its title as shown in the UI language (the Catalog Recipe's translation, else its own title) or in one of its Ingredients. A word matches the title by full-text prefix in that language's text search configuration, by pg_trgm word similarity (typos) or as a substring (scripts without spaces). A word matches an Ingredient when its Product matches the way Product search matches it in the UI language (`matchingProductIds` in `@foodie/db`, the same subquery `searchProducts` uses), or when the Ingredient's own name contains it, for Ingredients without a Product. So "chicken rice" finds a chicken dish with rice, and "морковь" finds a Catalog Recipe whose Ingredient is named "Carrot". Stop words of the language ("with") match every Recipe instead of none. Results list title matches first, then the usual order.

Search lives in `apps/api/src/recipe-search.ts` as a condition on `recipes` plus a rank, so filters (tags, cuisine, time, diet) add their own conditions with `and(...)` on the same list queries. Lists run inside `withTypoTolerance`, which lowers the pg_trgm threshold for the transaction.

Rejected: a search engine (another service to run and sync for a few thousand rows), and matching the whole query as one phrase (a query mixing a title word and a Product would find nothing).

## Consequences

- Description, Step texts, tags and cuisine are not searched.
- Translated Ingredient names of Catalog Recipes are not searched; their Products are.
- Every word adds subqueries; queries are cut at 8 words and 100 characters.
