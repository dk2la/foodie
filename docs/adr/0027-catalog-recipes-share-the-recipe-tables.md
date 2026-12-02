# Catalog Recipes share the Recipe tables and keep translations beside them

A Catalog Recipe is a row in `recipes` with `household_id` null, with its Ingredient Groups, Ingredients and Steps in the same tables as a Personal Recipe (ADR 0019). One set of tables means one reader, one recipe card, one foreign key for whatever points at a Recipe later (Planned Meals, Favorites), and a Fork is a plain copy of rows. Rejected: separate `catalog_*` tables (a second copy of the schema and of every query that reads a Recipe), and an explicit owner column (null already says "nobody owns it", and every Personal Recipe query already filters by the caller's Household, so a Catalog Recipe can never match one).

English is the Recipe's own rows. Each other UI language is one row in `recipe_translations` (Recipe, language): title, description, and the Ingredient Group names, Ingredient names and prep notes, and Step texts as JSON objects keyed by the id of the row they translate. A part missing from a translation, or a language with no translation, shows in English. Rejected: a translation table per part (four joins for the card), and positional arrays (break silently when a part is inserted). Products keep their own names (ADR 0016) and are named in the UI language the same way as on a Personal Recipe.

No API route writes Catalog Recipes: `/catalog` only lists and reads them, and `/recipes` routes filter by the caller's Household, so they answer 404 for a Catalog Recipe. The catalog is filled offline: `addCatalogRecipes` takes English input plus translations keyed by Ingredient key and Step position, adds the Recipes that are not there yet (fixed ids) and leaves existing ones alone. A few hand-written Recipes ship as a development seed (`pnpm --filter @foodie/api catalog:seed`).

## Consequences

- Account deletion leaves Catalog Recipes alone: they have no Household to cascade from. `recipe_translations` is listed as shared data (ADR 0017).
- The list pages by offset (`?offset=&limit=`, newest first); the catalog is small and changes rarely, so offset paging is stable enough.
- Cuisine and tags are not translated yet; they are meant to become fixed codes for filters.
- Changing a Catalog Recipe's text means rewriting its translations too, because they are keyed by row ids.
