# The catalog is generated offline, verified deterministically and committed as a seed file

The catalog (ADR 0009) lives in the repo as `apps/api/seed/catalog-recipes.json`: Catalog Recipes in English, with translations, Ingredients pointing at Products by USDA FDC id. Every deploy loads it with `addCatalogRecipes` after migrations and the Products import; Recipes already in the database are left alone, so loading is idempotent.

New Recipes come from `pnpm --filter @foodie/api catalog:generate`, run by hand in the "Generate Catalog" workflow with the `OPENROUTER_API_KEY` secret. It is an offline script, not an AI gateway task (ADR 0025): there is no User to log the cost against, and it prints the cost instead. Per run:

1. The model plans new classic dishes, told the existing titles; repeats are dropped in code.
2. For each dish the model writes the Recipe with structured output (Zod), with a Products search query per Ingredient.
3. The existing Products search (in a throwaway Postgres with the Products imported) finds candidates per Ingredient, and the model picks one or none. A pick outside the candidates is ignored, so a model can never invent an FDC id.
4. `verifyCatalogRecipe` checks the Recipe against the Products seed files, with no model and no database: every measured Ingredient must be matched (water and "to taste" items may stay unmatched), every matched one must be weighable (a spoonful of up to 15 ml may not be), and Nutrition per serving must be 80–1500 kcal and 40–1000 g.
5. Passing Recipes are appended to the catalog file; flagged ones go to `apps/api/seed/catalog-review.json` with their problems and are not seeded.

The workflow opens a PR into develop; the owner reviews it, and merging is the approval. CI re-runs verification on every committed Catalog Recipe, so a hand-fixed Recipe moved from the review file is checked too.

Rejected: matching Ingredients by search rank alone (USDA lists many variants, the top hit is often cooked or branded); letting the model name FDC ids directly (it invents them); a model-judged Nutrition check (not reproducible, and the Products database already knows the numbers); generating at deploy time (cost and unreviewed content in production).

## Consequences

- Fixing a seeded Recipe means a new id or a migration-like script: `addCatalogRecipes` never updates an existing Recipe (ADR 0027).
- Generated Recipes have no translations; translations (#24) and photos (#25) fill in the same file later.
- The bot's PR does not start CI by itself (GitHub does not run workflows for `GITHUB_TOKEN` pushes); close and reopen it, or push a commit, to run the checks.
