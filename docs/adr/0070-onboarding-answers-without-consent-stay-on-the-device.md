# Onboarding answers without consent stay on the device

The PRD ends onboarding with "the catalog, filtered by the answers", but a new User who declines health consent had every answer dropped (ADR 0018), so the Catalog wasn't filtered for them. Now the diet and allergy answers given without consent are kept in MMKV on the device only. They are never sent to the server, so the server processes no health data without consent and ADR 0018 holds unchanged.

- **Catalog.** The Catalog's own filters start from these answers (`catalogFiltersFromAnswers`), as preselected manual filters: the same chips and filter sheet as any filter the User picks, removable at will. They are not the Health Profile chip of ADR 0048, which stays for consented profiles. A removed chip lasts as long as the screen; the next launch preselects the answers again.
- **Health Profile.** When the User consents later, the Health Profile form starts from the answers where the profile holds no diet or allergies yet (`prefillFromDevice`). Saving the form moves them into the Health Profile and removes them from the device.
- **Dropped as before.** Goal, pace and measurements without consent are not kept: they only matter for Daily Targets, which need consent anyway.
- **Gone with the account.** Deleting the account forgets them with the rest of the device state.

An omnivore diet filters nothing in the Catalog but is still kept, to prefill the form.

Rejected: sending the answers to the server with a "not consented" mark. That would be processing special-category data without consent.

## Consequences

- The answers are on one device: a second device or a reinstall doesn't have them.
- The filters reach the server as ordinary `?diet=&allergen=` query parameters (ADR 0040), like any filter the User picks; nothing ties them to a person's health.
- A User who consents to Health Profile but never saves the form keeps the answers on the device, still as preselected Catalog filters.
