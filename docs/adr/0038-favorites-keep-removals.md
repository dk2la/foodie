# Favorites are Household rows that keep removals

A Favorite is a row in `favorites` (Household, Catalog Recipe) pointing at the Catalog Recipe itself, so it always shows the current text in the UI language and is never a copy (a copy is a Fork). Only a Catalog Recipe can be a Favorite: `PUT /favorites/:recipeId` answers 404 for a Personal Recipe or an unknown id. The row cascades from its Household (ADR 0007, ADR 0017) and from the Recipe.

Toggling works offline (ADR 0015), so it is one idempotent edit, `PUT /favorites/:recipeId { favorite, changedAt }`, applied only if newer than the stored one. Removing sets `favorite` false and keeps the row with its `changed_at`: deleting it would forget when it was removed, and an older add replayed from another device's offline queue would bring the Favorite back. Rejected: `POST` + `DELETE` (not last-write-wins across devices).

On the device, a toggle is queued with the Recipe's summary, and the Favorites list shows the saved list with queued toggles applied, so the heart and the Recipes tab change at once, offline too, and after a restart.

## Consequences

- Removed Favorites stay as rows; they are few and small, so they are not cleaned up.
- `GET /favorites` lists the Household's Favorites latest first, titled like the Catalog.
