# Catalog translations are made offline and remember the English they came from

Every Catalog Recipe is translated into the 9 UI languages other than English, in the committed catalog file (ADR 0036), as `translations` in the shape `addCatalogRecipes` already takes (ADR 0027). `pnpm --filter @foodie/api catalog:translate` makes them with a model through OpenRouter, run by hand in the "Translate Catalog" workflow and after every "Generate Catalog" run; both open a PR into develop, and merging is the approval.

- The model gets only the words: title, description, Ingredient Group names, Ingredient names and prep notes, Step texts, with structured output (Zod) in the same shape. Quantities, units, Products and timers are never sent and are shared by every language, so a translation cannot change them.
- `translationProblems` rejects an answer that does not line up with the Recipe (a part missing or extra, a null where English has text or the other way round) or whose numbers written in digits differ from the English ones (sizes, times, temperatures in Step texts). A rejected translation is not written; the summary lists it. CI runs the same check on every committed translation.
- Each translation keeps `source`, a short hash of the English words it was made from. A run translates only languages that are missing or whose `source` differs from the Recipe's English now, so re-runs cost only what changed. Quantities are not in the hash: changing one needs no new translations.
- The seed loader writes translations for Recipes already in the database too (upsert per Recipe and language), so translations added after a Recipe was first seeded reach production on the next deploy. It maps them to the existing rows by position, and only when the Recipe's English rows hash to the same value as the seed's English; otherwise its translations are left alone, as its rows are (ADR 0027).

Rejected: translating at deploy or request time (cost, and unreviewed text in production); the AI gateway (ADR 0025), as for catalog generation there is no User; a per-language model check of the meaning (not reproducible; the owner reviews the PR); comparing translations by content or a timestamp instead of a source hash (cannot tell an outdated translation from a hand-edited one).

## Consequences

- The 19 Recipes in the catalog when this landed were translated by Claude in the session rather than by the script, and passed the same checks.
- A hand edit to a translation is kept on later runs as long as the English is unchanged; leaving `source` out makes the next run translate it again.
- Cuisine and tags stay untranslated (ADR 0027).
