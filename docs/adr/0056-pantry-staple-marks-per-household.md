# Pantry Staples: the Product's default, overridden by a Household mark

Each Product has a Pantry Staple default (ADR 0013). A Household overrides it per Product with a row in `pantry_staples` (Household, Product, `pantry_staple`, `changed_at`), which cascades from the Household (ADR 0017) and from the Product. Marking and unmarking is one idempotent edit, `PUT /pantry-staples/:productId { pantryStaple, changedAt }`, applied only if newer than the stored one (ADR 0015), so it can be queued offline. Unmarking keeps the row with `false`: deleting it would bring back the default, and an older mark replayed from an offline queue would win.

The Store Section and Pantry Staple of a Shopping Item are not stored on the item: `GET /shopping-list` reads them from its Product and the Household's mark each time, so a mark or a fixed Product fact shows at once without building the list again. An item without a Product is in "other" and never a Pantry Staple.

Grouping is shared code (`groupShoppingList`): Store Sections in the order of `STORE_SECTIONS` (a walk through a store), items in list order inside a section, and Pantry Staples apart in a block the app keeps collapsed ("check if you have these at home"). On the device a long press on an item moves its Product between the list and the Pantry Staples; the change shows at once in every cached copy of the list.

## Consequences

- A mark applies to the Product everywhere, not to one Shopping List.
- There is no "back to the default" action; the Household's last choice stays.
