# Product events are sent by the server where it knows, with the Household as a property

Product metrics (#76) live in PostHog. An event is sent from the API (or the import worker, which runs the same code) whenever the server is the one that knows it happened: Planned Meals added, Shopping Lists built, Imports finished, Personal Recipes created, RevenueCat purchases, renewals and expirations (from the webhook), and every paid model call (from the AI gateway, right after it writes `ai_requests`). The app sends only what never reaches the server: onboarding finished, Cooking Mode opened, and the paywall shown and closed. Server events can't be lost to ad blockers, offline queues or old app versions, and they count retries and offline replays only once the server accepts them.

Household metrics ("weekly Households with an active Meal Plan") use a `household_id` property counted with `count(DISTINCT properties.household_id)` in a PostHog SQL insight, not PostHog group analytics, which is a paid add-on. The id is opaque, like the User id.

`analytics.track` awaits PostHog (Cloud Run throttles CPU after the response) but never throws: a lost event must not fail the request.

## Consequences

- Each tracked route waits for one PostHog call; with no `POSTHOG_KEY` (tests, local, forks) it returns at once.
- RevenueCat webhook retries can send a Pro event twice; conversion insights count unique Users.
- AI cost per User is in PostHog (`ai_request.cost_usd`) and, authoritatively, in `ai_requests` (see `docs/observability.md` for the query). The two differ after account deletion: `ai_requests` rows are deleted with the User (ADR 0017), PostHog events stay but carry only the opaque id.
