# A proposed Meal Plan is held to safe limits by code, and the User adds it or replaces with it

The Nutritionist's `build_meal_plan` tool (#74) proposes Planned Meals for a date range as one Proposal. The model picks only which existing Recipe (Personal or Catalog, by id) goes in which Meal Slot on which day, and how many servings; code does the rest (ADR 0006, ADR 0064):

- **Shape**: at most 7 days, starting today to 28 days ahead; every day in the range has Planned Meals; Meal Slots are the Household's; Recipes are ones it may plan and that fit the User's diet and allergies; servings are within Recipe limits.
- **Daily Nutrition**: each day is computed with `plannedDayNutrition`, as the Meal Plan screen does, from these Planned Meals alone.
- **Safe limits** (`planDayProblems` in `@foodie/shared`): no day below the safe minimum calories (`safeMinimumCalories`: 1200 kcal for women, 1500 for men, 1500 when the sex is unknown or there is no Health Profile), and, with Daily Targets, no day clearly under them (`targetProgress` says "under"): the Daily Targets already hold the safest pace, so a day well below them would lose weight faster than is safe. A plan breaking either is not proposed; the tool answers the model with each failing day so it can add meals or servings. Being over the Daily Targets is shown, not refused.
- **Red Flags**: the tool is not offered, refuses itself, and confirming refuses (ADR 0047, ADR 0064).

Confirming takes `?mode=add` (default) or `?mode=replace`. Add puts each Planned Meal at the end of its Meal Slot next to what is there; replace first removes every Planned Meal of the Household from `from` to `to`, in the same transaction. The card tells how many Planned Meals the range had when proposed and offers replace only then. Confirming is `outdated` when a Meal Slot is gone or a Recipe can no longer be planned or now breaks the diet or allergies.

## Considered options

- Code picks the Recipes and the model only describes them: simpler to make safe, but the model's strength is matching what the User asked for ("more fish, quick lunches").
- Merging by Meal Slot (replace only the slots the plan fills): harder to explain in one button than "add" or "replace these days".
- Checking safe limits only in the prompt: not a guarantee.

## Consequences

- Ingredients without a Product are not counted, so a plan of such Recipes may fall under the limits and be refused: the safe mistake.
- Daily Nutrition counts every planned serving (ADR 0031), so the model is told to plan the User's own portions.
- The totals on the card are a snapshot from when it was made; the Meal Plan recomputes them from current Product facts.
