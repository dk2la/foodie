# Ingredients always reference a Product from our own database

Each Ingredient stores a quantity, a unit and a reference to a Product, not a free-text string. The Products database is USDA FoodData Central imported into our Postgres, with names in 10 languages, per-piece weight and Store Section. Without this, neither Nutrition nor Shopping List totals ("1 onion" + "200 g onion") are possible. No external nutrition API is used at runtime: free, fast, no rate limits.

## Consequences

- Every Import and manual entry must match each line to a Product; unmatched Ingredients are allowed but are excluded from Nutrition and go into the Shopping List as is.
