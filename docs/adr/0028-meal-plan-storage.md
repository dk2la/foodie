# The Meal Plan is stored as Meal Slots and dated Planned Meals

A Household's Meal Slots are rows in `meal_slots`, ordered by `position`. A new Household gets the four default ones (breakfast, lunch, dinner, snack) in the transaction that creates it; Households that existed before got them from the migration. A default Meal Slot stores `default_name` and a null `name`, and the app names it in the UI language, so the names follow a language switch; renaming one (or adding one) stores the `name` the user typed.

A Planned Meal is a row in `planned_meals`: the Household, a Meal Slot, a Recipe, a calendar `date` (Postgres `date`, no time zone, so a meal stays on its day wherever the device is), its own `servings` (the Recipe's Servings when not given) and a `position` among the Planned Meals of the same Meal Slot and date, so a Meal Slot can hold several. It references `recipes` by id, which covers both Personal Recipes and Catalog Recipes (Catalog Recipes belong to no Household, ADR 0027); deleting a Recipe removes its Planned Meals, and deleting a Meal Slot removes the Planned Meals in it. Everything cascades from `households` (ADR 0017).

The app picks a Planned Meal's id. An add queued offline (ADR 0015) and sent twice is then saved once: the server answers the second time with the stored Planned Meal. The app reads the Meal Plan by week (`GET /meal-plan?from&to`, at most 62 days), and each week it opened stays in the persisted query cache for offline viewing.

## Consequences

- Daily Nutrition counts the Servings of the Planned Meals on that day, even when a Planned Meal is cooked for several days (owner's decision).
- Moving a Planned Meal changes its `date`, `meal_slot_id` and `position`; edits that must survive offline need a `changed_at` per row (ADR 0015).
- Planned Meals are listed with the Recipe title in the UI language (`Accept-Language`, as for Catalog Recipes) and `isCatalog`, so the app opens the right recipe card; the app caches each week per language.
