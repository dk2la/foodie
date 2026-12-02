# Meal Slots are edited online, and removing one asks about its Planned Meals

The Household renames, adds, reorders and removes its Meal Slots through `/meal-slots` (`POST /`, `PATCH /:id`, `PUT /order`, `DELETE /:id`), a route module of its own next to the Meal Plan's. The Meal Slots are still read with the Meal Plan (`GET /meal-plan`).

- **Rename** stores the `name` the user typed (1–40 characters, trimmed). A default Meal Slot keeps its `default_name`, but the app then shows `name`.
- **Add** puts the new Meal Slot after the last one, with a `name` and no `default_name`.
- **Reorder** takes all of the Household's Meal Slot ids in the new order and rewrites `position` 0…n-1; a list that isn't exactly the Household's Meal Slots is refused.
- **Remove** a Meal Slot that has Planned Meals (on any date, not only the week on screen) is refused with 409 and their number unless the request says what to do with them: `plannedMeals=delete` deletes them with the Meal Slot (ADR 0031's cascade), `plannedMeals=move&to=<id>` moves each to the end of the Meal Slot `to` on its own date, keeping their order. The app asks the user which, offering every other Meal Slot as a target. An empty Meal Slot is removed without asking. The last Meal Slot can't be removed, so there is always somewhere to plan.

Unlike Planned Meals, these edits are online only (not queued, ADR 0015): they are rare, and a removal needs the server's count of the Planned Meals in the Meal Slot to ask the right question. The app updates its cached weeks at once for rename and reorder and refetches them after every edit.

## Consequences

- Positions may have gaps after a removal; only their order matters.
- A Planned Meal added offline into a Meal Slot that was removed meanwhile is rejected when it is sent (`unknown meal slot`), and the app refetches the week.
