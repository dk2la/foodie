# Plan Templates copy Planned Meals by day and apply as add or replace

A Plan Template is a row in `plan_templates` (the Household, a `name`, and `days`: how many days the saved range spans, empty days included) with its meals in `plan_template_meals`: a `day` counted from the first (0-based) instead of a date, the Meal Slot, the Recipe, the Servings and the `position` they had. Both cascade from `households` (ADR 0017); a template meal also goes when its Recipe or Meal Slot is deleted, as a Planned Meal does (ADR 0031).

`/plan-templates` (`GET /`, `POST /`, `PATCH /:id`, `DELETE /:id`, `POST /:id/apply`):

- **Save** `{name, from, to}` (a Meal Plan range, at most 62 days) copies the Planned Meals in it. A range with nothing planned is refused (`nothing planned`) instead of saving an empty template.
- **Apply** `{start, mode}` plans the template's meals on `start + day`, each with a new id. `mode` is the user's choice: `add` keeps what is already planned and puts the template's meals after it in each Meal Slot; `replace` first removes every Planned Meal on the template's days (all Meal Slots, empty template days included), so the days end up exactly as saved. It answers the dates it covered and how many Planned Meals it added.
- **Rename** and **delete** as for other named things; deleting twice answers 204.

A template refers to Meal Slots by id, so it follows renames and reorders. When a Meal Slot is removed, its template meals do what the user chose for its Planned Meals (ADR 0041): `move` moves them to the end of the target Meal Slot on their day, `delete` deletes them. An empty Meal Slot is removed without asking, and its template meals go with it.

Plan Templates are online only, like Meal Slot edits (not queued, ADR 0015): applying writes many Planned Meals at once and must see the server's Meal Plan to add after it or replace it. The app refetches every cached Meal Plan week after applying. The stored Shopping List is not rebuilt (ADR 0051); an automatic rebuild (#44) must also follow an apply.

## Consequences

- A template keeps a Recipe by reference: editing the Recipe later changes what the template plans; deleting it drops it from the template.
- Planned Meals added by an apply have no `changed_at`; offline edits of them follow ADR 0044 as usual.
