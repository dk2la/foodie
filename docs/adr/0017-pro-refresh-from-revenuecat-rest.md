# The app asks the API to refresh Pro from RevenueCat after a purchase or restore

Webhooks alone leave two gaps (ADR 0014): a purchase reaches the API seconds after the store says it succeeded, and after "Restore purchases" on a new device (a new Guest) RevenueCat sends only a TRANSFER event, which tells us who lost Pro but not until when the new owner has it. So after a purchase or restore the app calls `POST /me/pro/refresh`; the API reads the caller's subscriber from the RevenueCat REST API (`GET /v1/subscribers/{id}`, secret key `REVENUECAT_SECRET_API_KEY`) and stores the `pro` expiry as if it were an event at the current time. Older webhooks then can't undo it; newer ones still win. The client also trusts the store's own answer (RevenueCat SDK `CustomerInfo`) to unlock the UI at once, but Pro routes keep checking only the `entitlements` table.

## Considered options

- Waiting for the next webhook after a transfer: Pro would be missing on the new device until the next renewal, up to a year.
- Trusting the client's claim on Pro routes: anyone could patch the app and use AI features for free.

## Consequences

- Without `REVENUECAT_SECRET_API_KEY` the refresh answers 503; the app ignores it and Pro arrives with the next webhook (purchases work, restores on a new device wait).
- The refresh only ever reads the caller's own User id, so it can't grant Pro to someone else.
