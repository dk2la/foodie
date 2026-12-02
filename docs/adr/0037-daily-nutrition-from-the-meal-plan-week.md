# Daily Nutrition is computed on the device from Ingredients sent with the Meal Plan

Each Planned Meal in `GET /meal-plan` carries its Recipe's Ingredients: the name in the UI language, the quantity, and the matched Product with the same facts as on the recipe card (ADR 0024). The app computes Daily Nutrition with the shared `plannedDayNutrition` (Nutrition per serving times each Planned Meal's Servings, ADR 0031), so a week opened once shows its totals offline and they follow every add, Servings change, move or removal at once.

We chose this over loading each planned Recipe separately (one request per Recipe, and a week is useless offline unless every card was opened) and over the API computing totals (ADR 0024: the API returns no computed Nutrition).

## Consequences

- A Planned Meal added offline takes its Ingredients from the Recipe the device has cached (its card was opened). Otherwise `ingredients` is null on the device until the week is fetched again, and the day names that Recipe as not counted instead of showing a silently low total.
- Ingredients left out of Nutrition (no Product, no quantity, no conversion to grams) are named under the day's totals, with their Recipe.
- The Shopping List can build from the same `recipe.ingredients`.
