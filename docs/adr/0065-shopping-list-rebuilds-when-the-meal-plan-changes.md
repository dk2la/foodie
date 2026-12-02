# The Shopping List rebuilds itself when the Meal Plan changes, matching items to keep ids and checkmarks

Every change to Planned Meals calls `rebuildShoppingListIfAffected(db | tx, householdId, dates)` with the dates the meals had before and after: adding, changing (Servings, date, Meal Slot) and removing a Planned Meal, removing a Meal Slot with its Planned Meals, applying a Plan Template (every day it covers), and deleting a Personal Recipe (the dates of the Planned Meals that go with it through the foreign key cascade, read before the delete in the same transaction). If any date falls in the stored Shopping List's range, the list is built again for that range, in the same transaction as the change when the caller has one. Nutritionist Proposals that edit the Meal Plan call it too. Changes outside the range, and Households without a list, cost one locked `select`.

A rebuild locks the `shopping_lists` row (rebuilds run one at a time) and the built items' rows (a checkmark arriving meanwhile waits and then applies), builds the items with the shared `buildShoppingList`, and runs the shared `mergeShoppingItems`:

- A built item continues the stored one with the same Product and unit (a Product has one item per dimension, in g, ml or pcs), or, for an unmatched Ingredient, the same name and unit; repeated keys match in order.
- A match keeps its row id and its `bought` and `changed_at`. Stable ids mean a checkmark queued offline for the item still lands after a rebuild (closing the gap in ADR 0053).
- A bought item whose amount grew is unchecked, with `changed_at` set to the rebuild time: what was bought is no longer enough, so it must not stay silently checked. A checkmark tapped before the rebuild and sent after it loses to that; one tapped after wins. A shrunk or unchanged amount keeps the checkmark.
- Built items without a match are new rows; stored built items without a match are deleted. Manual items are never touched (ADR 0062).

`PUT /shopping-list {from, to}` uses the same path: built again for the same range it keeps ids and checkmarks; for another range the built items start fresh and unchecked (last week's bought milk says nothing about this week's).

The list stores the UI language it was last built in (`shopping_lists.language`), so an automatic rebuild names unmatched Ingredients as the user saw them (they come from Recipe translations) and matches them.

The app invalidates its cached Shopping List after Meal Plan edits are sent (Planned Meals, Meal Slots, Plan Templates), so the list shown updates without the user building it again.

## Consequences

- Editing a Recipe's Ingredients does not rebuild lists that plan it; building the list again picks it up.
- A Product item whose dimension changes (e.g. "2 onions" becomes "350 g onion" when a gram amount joins) is a new item and starts unchecked.
- Each Meal Plan edit inside the range rebuilds the whole list; lists are small (one household, at most a few weeks), so that's fine.
