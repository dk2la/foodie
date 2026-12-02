# The Shopping List is built on the server and stored per Household

A Household has one Shopping List: a row in `shopping_lists` (keyed by the Household, with the date range it was built for) and its Shopping Items in `shopping_items`, ordered by `position`. Both cascade from `households` (ADR 0017).

`PUT /shopping-list {from, to}` loads the Planned Meals in the range with their Recipes' Ingredients and Product facts (the same query as the Meal Plan), runs the shared `buildShoppingList`, and replaces the stored items in one transaction. `GET /shopping-list` returns the stored list. Building runs on the server, not the device, because only the server is sure to have every planned Recipe's Ingredients; the result is stored so the list stays the same between devices and visits until the user builds it again.

A Shopping Item is a row, not part of a JSON blob, so later work can change one item at a time: bought checkmarks with a `changed_at` per row (ADR 0015), manual items as another `kind`, Store Sections and Pantry Staples read from its Product, and a rebuild that matches new items to old ones by Product to keep checkmarks and manual items. A Product's total is stored unrounded in g, ml or pcs with `approximate` and `pieces` ("~350 g, ≈2 pcs"); the app rounds it with `roundForCooking` for display. A Product item keeps `product_id` and is named in the UI language when read; `name` keeps the name at build time in case the Product is deleted. An unmatched Ingredient keeps its name as written.

The app keeps the last loaded list in the persisted query cache (per UI language), so it is viewable offline; building needs a connection.

## Consequences

- Changing the Meal Plan does not change the stored list until it is built again (automatic rebuild is #44).
