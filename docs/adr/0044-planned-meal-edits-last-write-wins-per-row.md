# Planned Meal edits are last-write-wins per row; removing wins

A Planned Meal is edited with `PATCH /meal-plan/planned-meals/:id`: new Servings, a move to another date or Meal Slot, or both, with the `changedAt` the edit was made on the device (ADR 0015). `planned_meals.changed_at` keeps the time of the latest applied edit of the whole row; an older edit changes nothing and the server answers with the stored Planned Meal, so the app shows what won. One timestamp per row instead of one per field keeps it simple: two devices editing the same Planned Meal at once is rare in a one-Member Household (ADR 0007). A move puts the Planned Meal at the end of its new Meal Slot.

`DELETE /meal-plan/planned-meals/:id` removes the row outright, with no tombstone: a remove beats any edit, even a later one, and a remove sent twice answers 204 both times. An edit of a removed Planned Meal answers 404, and the app drops it.

On the device, adds, edits and removes of Planned Meals share one offline queue scope, so they reach the server in the order they were made (an edit of a Planned Meal added offline never arrives before the add). Each shows in the cached weeks at once.

## Consequences

- When several Members share a Household, concurrent edits of different fields of one Planned Meal can lose one of them; a per-field `changed_at` would fix that if it matters.
