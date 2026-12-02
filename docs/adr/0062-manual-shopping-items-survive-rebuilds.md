# Manual Shopping Items are rows of kind `manual` that survive rebuilds

The user adds their own Shopping Items ("paper towels") to the stored Shopping List (ADR 0051). Each one is a `shopping_items` row of kind `manual`: just a name as typed, with no Product, no quantity, in Store Section "other" and never a Pantry Staple. Building the list again deletes only the built rows (`product`, `unmatched`), so manual items stay — the automatic rebuild (#44) relies on this. `GET /shopping-list` lists built items first, then manual ones in the order they were added.

Adding, renaming and removing work offline (ADR 0015), so each is safe to replay:

- `POST /shopping-list/items { id, name, changedAt }` with an id made on the device (so an item added offline can be checked, renamed or removed before it is sent); the same id again changes nothing. 404 when the Household has no Shopping List yet: the app offers adding only once a list exists.
- `PATCH /shopping-list/items/:id { name, changedAt }` applies only if newer than the stored `name_changed_at`, a timestamp of its own so renaming and checking an item off never overrule each other.
- `DELETE /shopping-list/items/:id` removes a manual item outright and answers 204 even when it is already gone; a removal beats any rename (as in ADR 0044). Built items are never removed this way.

On the device, adds, renames, removes and bought checkmarks share one queue scope, so they reach the server in the order they were made, and pending ones are applied to the cached list when it is shown.

Sharing builds plain text on the device from the shown list: what is left to buy (bought items left out), by Store Section in store order with localized names, quantities rounded as on screen with `roundForCooking`, then the Pantry Staples to check at home; the system share sheet sends it.

## Consequences

- A manual item has no quantity field: the user writes it into the name ("2 rolls of paper towels").
- Manual items stay until the user removes them; building a list for other dates keeps them too.
