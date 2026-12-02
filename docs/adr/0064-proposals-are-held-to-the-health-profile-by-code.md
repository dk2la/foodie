# Proposals are held to the Health Profile by code, when made and when confirmed

The Nutritionist's tools that change the Meal Plan (`replace_planned_meal`, #73; building a Meal Plan, #74) and the Recipes it proposes must respect the User's Red Flags, diet and allergies. The prompt asks the model for that, but a prompt is not a guarantee, so code enforces it (`apps/api/src/nutritionist/safety.ts`):

- **Red Flags (ADR 0047)**: on a Red Flag, tools that change the Meal Plan are not offered to the model at all, their `execute` refuses too, and confirming such a Proposal answers 409 `outdated` if a Red Flag was added since it was made.
- **Diet and allergies (ADR 0040)**: an existing Recipe passes when the Recipe filters (`recipeFiltersWhere` with `healthProfileFilters`) would list it; a new Recipe passes when every Ingredient's Product passes `dietaryConflict` from `@foodie/shared`, the same rule in code. As in the filters, an Ingredient with no Product or no derived facts fails when the User has a diet or allergies: Foodie can't vouch for it. The tool answers the model with each failing Ingredient and why, so it can pick another Product or Recipe. This applies to `create_recipe` as well.
- Both are checked again in the confirming transaction, against the Health Profile as it is then: a Proposal that now breaks it is `outdated` and can only be rejected.

To name what to change, the model sees ids in its context: each Personal Recipe, Meal Slot and Planned Meal. A read-only `find_recipes` tool searches Personal and Catalog Recipes (already filtered by diet and allergies) and returns ids with Nutrition per serving computed by code. A reply may now take up to 5 model calls (ADR 0061 had 3): find, propose, fix an invalid input once, comment.

A replacement keeps the Planned Meal's date, Meal Slot and Servings and swaps its Recipe. The Proposal keeps the Planned Meal as it was (Recipe, date, Meal Slot, Servings); confirming updates the row only where all four still match, so an edit or removal since makes it `outdated`. The update sets `changedAt` to now, so older offline edits from a device don't undo it (ADR 0044).

## Considered options

- Only the prompt: the model can still slip, and an allergen is the mistake that hurts.
- Checking only when the Proposal is made: the Health Profile can change before the User confirms.
- Comparing `updatedAt` for staleness: timestamps lose precision in JSON; comparing the fields that matter is exact and ignores harmless writes.

## Consequences

- Without a Health Profile (no consent) nothing is restricted, as with the Recipe filters.
- A User with a diet or allergies gets fewer Recipes from the Nutritionist, never a riskier one.
