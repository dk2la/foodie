# The device computes a Recipe's Nutrition from Product facts sent with each Ingredient

`GET /recipes/:id` returns each matched Ingredient with its `product`: id, name, nutrients per 100 g, `pieceWeightG` and `densityGPerMl`. The app rescales quantities for the Servings control (`scaleIngredients`) and computes Nutrition per serving (`recipeNutrition`) itself, with the shared code from `packages/shared` (ADR 0006). The API stores and returns no computed Nutrition. This keeps one calculation for every client, makes the Servings control instant and offline (the Recipe is in the persisted query cache, ADR 0004), and means a corrected Product fact shows up in every Recipe without a recompute.

The Product name comes in the app's UI language, taken from the request's `Accept-Language` header (first tag only), else the User's saved language, else English; without a translation it falls back to the English name (ADR 0016). A header rather than a query parameter keeps the typed client call unchanged for callers that don't care. The app keys the cached Recipe by language.

## Consequences

- Each Ingredient carries a copy of its Product facts; a Recipe response grows by a few numbers per line, which is cheap.
- Ingredients without a Product, without a quantity, or whose unit can't be converted to grams are left out of Nutrition and shown as such on the card, never guessed (ADR 0005).
- Daily Nutrition and the Shopping List can reuse the same `product` facts from the Recipes they load.
