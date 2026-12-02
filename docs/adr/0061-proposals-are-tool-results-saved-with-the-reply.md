# Proposals are made by tools, saved with the reply and applied only through a confirm endpoint

The Nutritionist's model changes nothing itself. Each action it may take is a tool in `apps/api/src/nutritionist/tools.ts` whose `execute` only builds a Proposal: it validates the model's input, fills in everything code must decide (Products matched by the Products search, Nutrition computed by the shared code, ADR 0006) and hands the Proposal to the reply. The tool answers the model with the computed numbers, so its comment quotes them rather than inventing its own. Invalid input is answered with the validation problems and proposes nothing.

A Proposal streams to the app as a `proposal` event the moment the tool makes it, and is saved in `proposals` with the Nutritionist's message once the reply ends, in the same transaction; `GET /conversations/:id` returns each message with its Proposals. The app shows each as a card with confirm and reject. `POST /conversations/:id/proposals/:proposalId/confirm` applies it in one transaction that first flips it from `pending` to `confirmed`, so it is applied once even when confirmed twice; `.../reject` marks it `rejected`. Either answers 409 `already_decided` (with the Proposal) when it was decided before, and confirm answers 409 `outdated` when what it was made from has gone (a deleted Product). Confirming needs no Pro: no model is called.

A Proposal is generic: `kind`, `status`, `content` (what the change is) and `result` (what confirming made), typed per kind in `@foodie/shared` (`Proposal` union). The first kind is `create_recipe`: content is a `recipeInputSchema`-valid Recipe and its Nutrition per serving; the result is the new Personal Recipe's id. Replacing a Planned Meal (#73) and building a Meal Plan (#74) add a kind, a tool and an `apply` function each. Tools that build a plan are not offered on a Red Flag (ADR 0047).

To let the model call a tool and then comment on it, a Nutritionist reply may take up to 3 model calls (`maxSteps`); the gateway logs them as one request and starts the text after a tool call on a new paragraph. The history the model sees ends each message with a note per Proposal and its status, so it knows what the User confirmed.

## Considered options

- The model writes the change into its text and the app parses it: unvalidated, and the model would compute the numbers.
- Applying in the tool and offering undo: changes data before the User agreed, against ADR 0006.
- One table per kind: more migrations and joins for the same four columns.

## Consequences

- Proposals belong to the Conversation and are deleted with it, and so with the User (ADR 0017); a confirmed Recipe belongs to the Household and stays.
- A reply that fails midway saves nothing, so its streamed Proposals vanish when the app reloads the Conversation; the card cannot be confirmed while its reply is still streaming.
- A Proposal's content is a snapshot: Nutrition shown on the card is from when it was made, and the saved Recipe's card recomputes it from current Product facts (ADR 0024).

## Update (2026-12)

Owner decision: confirming a Proposal stays free (no Pro). Pro gates talking to the Nutritionist, where the model is called; applying what it proposed calls no model.
