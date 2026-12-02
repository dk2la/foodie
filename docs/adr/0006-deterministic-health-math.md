# Code, not the model, calculates targets and nutrition

Daily Targets (Mifflin–St Jeor / Katch–McArdle, TDEE, deficit/surplus, macronutrients), Nutrition for recipes and the Meal Plan, and safe limits (minimum calories, maximum rate of change) are computed by deterministic code in `packages/shared`. The Nutritionist receives the finished numbers and explains them but never makes them up. Language models make arithmetic mistakes, and here a mistake is a health risk.

## Consequences

- Any data change suggested by the Nutritionist is a Proposal, applied only after the user confirms it.
- Red Flags are checked by code before the model is called.
