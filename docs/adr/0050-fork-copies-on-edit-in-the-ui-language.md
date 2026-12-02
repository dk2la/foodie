# A Fork is a copy made when editing starts, in the UI language, pointing back at its origin

Tapping Edit on a Catalog Recipe calls `POST /catalog/:id/fork`, which copies the Catalog Recipe, as it reads in the caller's UI language, into a new Personal Recipe of the caller's Household, and the app opens that copy in the edit form. The copy is plain rows like any Personal Recipe (ADR 0027 shares the tables); it has no translations, so it stays in the language it was forked in. `recipes.forked_from_id` remembers the Catalog Recipe it came from, `ON DELETE SET NULL`, so removing a Catalog Recipe never removes anyone's Fork.

Rejected: copy-on-save (the edit form would need a second mode that writes to a different place, and the form's Ingredient keys would have to be remapped at save); a Fork that keeps every translation (a Personal Recipe is in one language, and the user's edits would make the other languages wrong); reusing an existing Fork of the same Catalog Recipe (a user may want a fresh copy; a stray copy is easy to delete).

## Consequences

- Leaving the edit form without saving keeps the Fork among Personal Recipes.
- Forking needs a connection: the app needs the server's id of the copy to open it.
- A Fork is a Personal Recipe in every other respect: it cascades from its Household (ADR 0017) and is edited, translated and deleted like one.
- A Fork starts without a photo: the Catalog Recipe's photo files stay its own, so deleting a Fork can never remove them.

## Update: the Fork is made on save

Making the copy when Edit is tapped left a stray Personal Recipe every time the user opened the form and left without saving. Now Edit opens the edit form pre-filled from the Catalog Recipe as it reads in the UI language (`recipeToInput`), and nothing is created until the user saves: the save sends the edited Recipe (`recipeInputSchema`) to `POST /catalog/:id/fork`, which creates the Personal Recipe with `forked_from_id` set and returns it, and the app opens its card. The Ingredient keys need no remapping: the form's keys are the Catalog Recipe's Ingredient ids and the insert gives the Fork its own. This supersedes "Rejected: copy-on-save" above and the first consequence: leaving the form without saving creates nothing. Saving needs a connection; the other consequences stand.
