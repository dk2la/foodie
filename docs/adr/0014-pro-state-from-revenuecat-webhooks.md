# The API keeps Pro state from RevenueCat webhooks

The API stores each User's `pro` entitlement (expiry, last event) in its own `entitlements` table, updated only by RevenueCat webhooks authenticated with a shared Authorization header. Pro features check this table, never the client's claim and never a live RevenueCat call. Each event sets state (active until a time, or revoked at a time) instead of toggling it, and an event older than the stored one is ignored, so retries and out-of-order delivery are safe without an event log. The RevenueCat app user id is our User id, so Pro belongs to the User, not the Household. Which features need Pro is the `FREE_FEATURES` environment variable on Cloud Run (every feature is Pro only unless listed), so changing it needs no app release and no code deploy.

## Considered options

- Calling the RevenueCat REST API on every Pro request: always fresh, but adds latency and an outage dependency to every AI call.
- Refreshing from the REST API on each webhook (RevenueCat's recommendation for complex cases): needs the secret API key and makes tests depend on a mock; the event fields are enough for monthly/yearly subscriptions.

## Consequences

- Access starts when the webhook arrives (usually seconds after purchase). If that delay hurts, add a refresh endpoint that reads the subscriber from the REST API with a `REVENUECAT_SECRET_API_KEY`.
- On a TRANSFER event the previous owner loses Pro, but the new owner gets it only on the purchase's next event. Linking a sign-in to a Guest must keep the User id (or trigger a refresh) so Pro is not lost.
