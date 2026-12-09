# Account deletion relies on ON DELETE CASCADE, enforced by a schema test

Deleting an account (`DELETE /me`) removes the User and every Household they are the only Member of; Postgres removes everything else. Every table that holds user data must reference `users` or `households` (directly, or through another such table) with `ON DELETE CASCADE`. Tables of shared data (Products, Catalog Recipes, Better Auth verifications) are listed in `SHARED_TABLES` in `apps/api/src/account.test.ts`. That test fails when a table is neither, or when a key to `users`/`households` does not cascade, so a new table cannot silently survive deletion. A hand-written list of deletes would go stale as features add tables.

## Consequences

- A ticket that adds a table of user data adds the cascading foreign key; a ticket that adds a shared table adds it to `SHARED_TABLES`.
- Data outside Postgres (photos in object storage, RevenueCat, PostHog) is not reached by the cascade: `deleteAccount` in `apps/api/src/account.ts` must delete it explicitly, and the ticket that introduces such data extends it.
- Amended (#187): `deleteAccount` deletes the RevenueCat subscriber through RevenueCat's REST API (`REVENUECAT_SECRET_API_KEY`) and the Recipe photos before any row goes; if either fails, the account stays and deletion can be retried. PostHog events stay, as ADR 0058 decided.
- When Households become shared, deleting a Member keeps a Household that still has other Members.
