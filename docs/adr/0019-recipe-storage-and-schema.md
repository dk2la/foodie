# A Recipe is stored as rows and validated by one shared schema

A Recipe is a row in `recipes` plus rows in `recipe_ingredient_groups`, `recipe_ingredients` and `recipe_steps`, each ordered by `position`, rather than one JSON document. Ingredients must join to Products for Nutrition, Shopping List totals and search by Product (ADR 0005), which rows with a foreign key make cheap and safe; deleting a Product sets the Ingredient's `product_id` to null instead of losing the line. Each Ingredient keeps the name the user saw (`name`) even when a Product is matched, so an unmatched Ingredient is the same row with `product_id` null. A Step links its Ingredients through `ingredient_ids`, an array of ids in the same Recipe.

`recipeInputSchema` (Zod, `packages/shared`) is the only definition of a valid Recipe: the app's form resolves with it and the API validates request bodies with it. Because Ingredients have no ids until they are saved, the input gives each one a `key` unique within the Recipe and Steps reference those keys; the API turns keys into row ids. Every query on `recipes` filters by the caller's Household (ADR 0007).

## Consequences

- Editing a Recipe (replace its groups, Ingredients and Steps in one transaction) can send existing Ingredient ids as keys.
- Catalog Recipes will need `household_id` to become nullable or a separate owner marker.
