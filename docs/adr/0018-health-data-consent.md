# Health data is stored only while the User consents

The Health Profile is GDPR special-category data. Its row (`health_profiles`, keyed by the User) is created by giving consent and holds the version of the consent text (`HEALTH_CONSENT_VERSION` in `packages/shared`) and the time consent was given. Without that row the API refuses to store any Health Profile field. Withdrawing consent deletes the row, and with it every field and the disliked Products; nothing is kept "just in case". Deleting the User deletes it too.

## Consequences

- No consent history is kept after withdrawal: we would have no basis to hold it.
- A new consent text means a new `HEALTH_CONSENT_VERSION`; the API accepts consent only to the current version, and the app asks again when the stored version is older.
- Health data never reaches analytics or crash reports: no PostHog event carries it, Sentry events from the API and the app drop request bodies, headers and query strings, the app also drops console breadcrumbs and all breadcrumb data but an HTTP request's method, status and path, and validation errors do not echo submitted values.

## Update (2026-12)

Withdrawing consent also deletes all the User's Nutritionist Conversations, with their messages and Proposals, in the same transaction as the Health Profile: they discussed the health data. The app's confirm dialog says so and drops its cached Conversations afterwards (owner decision).
