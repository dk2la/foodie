# A Recipe's diet and allergens come from its Products, derived from USDA by rules

Recipe lists filter by tags, cuisine, total time, diet type and allergens. Diet and allergens are not read from a Recipe's tags or cuisine: those are free text anyone can type ("vegan" on a dish with butter), and a wrong answer about an allergen can hurt someone. Instead each Product carries two more facts, derived the same way as its Store Section (ADR 0013), and a Recipe fits a filter when every one of its Ingredients does:

- **`diet`**: the strictest diet the Product fits, in the Health Profile's terms: `vegan`, else `vegetarian` (milk, eggs, honey), else `pescatarian` (fish, shellfish), else `omnivore` (meat, poultry, gelatin, lard, meat broths).
- **`allergens`**: which of the Health Profile's allergies the Product contains: gluten, lactose, milk, eggs, peanuts, tree nuts, soy, fish, shellfish, sesame.

The rules (`packages/db/src/products/diet.ts`, with tests) read the USDA category and name, which in USDA lists what a food is made of ("Soup, chicken noodle", "Cookies, butter", "Noodles, egg"). Where a name leaves it open, they lean to "contains": every baked good has gluten unless it says gluten-free, sweet baked goods are assumed to have milk and eggs, "with nuts" means both peanuts and tree nuts, any milk product counts as lactose unless it says lactose-free, oats count as gluten. False friends are removed first (peanut butter, coconut milk, oyster mushrooms, ginger ale). The curation script writes both facts into `product-facts.json` and the import stores them; a check constraint keeps them on the Health Profile's lists.

A Recipe passes a diet filter when every Ingredient's Product has a diet within it (a vegetarian Recipe may use vegan Products), and an allergen filter when no Ingredient's Product contains one of the allergens. **An Ingredient with no Product, or a Product whose facts are not derived yet (null), is unknown, and an unknown Ingredient fails every diet and allergen filter.** Hiding a Recipe the app cannot vouch for is the safe mistake. The facts are joined at query time, not copied onto the Recipe, so a corrected rule reaches every Recipe at the next import with no recompute.

Rejected: trusting tags (free text, wrong for allergens); asking a language model per Product (not deterministic, costs money, can't be reviewed as a diff); storing a Recipe's derived diet and allergens on the Recipe (goes stale when Product facts change, and every Recipe write would have to recompute it).

Filters travel as query parameters on the list routes (`?tag=&cuisine=&maxMinutes=&diet=&allergen=`, repeatable), parsed by `recipeFiltersQuerySchema` in `packages/shared`, and become one SQL condition (`apps/api/src/recipe-filters.ts`) that the list query ANDs with its own conditions, so they combine with each other and with search. `GET /catalog/facets` and `GET /recipes/facets` list the tags and cuisines to offer.

## Consequences

- The facts describe the generic USDA food, not the brand a user buys: the app says so next to the filters and asks users to check labels. They are a guide, not a medical guarantee.
- Recipes with unmatched Ingredients (say "water" with no Product) disappear under any diet or allergen filter. Matching more Ingredients to Products shows more Recipes.
- Lists show a Recipe only when the whole Recipe passes; optional Ingredient Groups ("to serve") count too.
- A wrong fact is fixed by changing a rule, re-running `usda:curate` and reviewing the diff of `product-facts.json`; the import on the next deploy applies it.
- The Health Profile's diet type and allergies use the same values, so applying them as default filters (#48) is passing them through.
