# The Health Profile filters the Catalog by default, applied by the app

The Catalog and its search hide Recipes that conflict with the Health Profile's diet type and allergies, so the user doesn't see Recipes they can't eat (#48). The app does this, not the API: it adds the profile's diet and allergies to the filters it already sends (`?diet=&allergen=`, ADR 0040) with `withHealthProfile` from `packages/shared`, which keeps the stricter of the two diets and every allergen of both. The API stays unaware of where a filter came from.

- **On by default, off for a while.** The applied restrictions show as one marked chip above the list ("Health Profile: Vegetarian, Without milk") and as a switch in the filter sheet. Tapping the chip switches them off until the app restarts; the chip stays, greyed, to switch them back on. "Clear all" clears only the user's own filters.
- **Offline and current.** The Health Profile comes from the persisted query cache (ADR 0004), so the filters apply offline with the profile last loaded, and a saved change or a withdrawn consent (which empties the cache entry) applies at once.
- **Only with consent.** Without a Health Profile (no consent, ADR 0018) nothing is filtered. An omnivore diet and no allergies filter nothing either.
- **Not Personal Recipes.** The user wrote or saved those on purpose; hiding them would look like data loss. The meal plan's Catalog picker is not filtered yet either.

Rejected: the API reading the caller's Health Profile and filtering the Catalog itself, with a parameter to switch it off. It would make every Catalog request read health data, hide from the app why Recipes are missing, and need the network to know the profile, while the app already holds the profile and the filter parameters exist.

## Consequences

- Another client (say, a web app) has to apply the profile itself; `withHealthProfile` is shared for that.
- Disliked Products are not applied: they are preferences, not restrictions, and a later ticket may rank rather than hide.
- The filters inherit ADR 0040's limits: they go by the generic Product, hide Recipes with unrecognized Ingredients, and are a guide, not a medical guarantee.
