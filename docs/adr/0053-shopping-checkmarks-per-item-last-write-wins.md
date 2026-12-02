# Bought checkmarks live on the Shopping Item row, last-write-wins by device time

A Shopping Item's checkmark is two columns of its `shopping_items` row (ADR 0051): `bought` and `changed_at`, the device time of the latest applied edit (ADR 0015; null until first set). `PUT /shopping-list/items/:id/bought { bought, changedAt }` sets it only if newer than the stored one, a future `changedAt` counting as now, and answers with the stored value, so the app shows what won. It is one idempotent edit, not check/uncheck endpoints, so replays from an offline queue are harmless. An item the Household doesn't have (another Household's, or one dropped when the list was built again) answers 404, and the app drops the edit.

On the device, a checkmark is a mutation registered with `registerOfflineMutation`: queued while offline, persisted with the query cache so it survives a restart, and sent in order when the connection returns. `useShoppingList` returns the cached list with queued checkmarks applied, so a tap shows at once; bought items move below the rest, dimmed and struck through.

The row keeps its Product id (or the unmatched Ingredient's name) next to the checkmark, so a later rebuild (#44) can match new items to old ones and carry `bought` and `changed_at` over. Rejected: a separate checkmarks table keyed by Product, because one Product can give several items (one per dimension) and unmatched Ingredients are not unique by name.

## Consequences

- A checkmark queued offline for an item whose list was rebuilt before it was sent is lost. Since ADR 0064 a rebuild keeps matched items' ids, so this happens only when the item itself is gone or the list was built for other dates.
- One timestamp per item: two Members checking the same item at once resolve to the later tap.
