# Linking a sign-in method keeps the Guest's User; a taken identity means an explicit switch

Better Auth's anonymous plugin upgrades a Guest by signing in with the new method, which creates a new User and deletes the Guest. We don't use that path for linking, because the User id (and through the Member row, the Household) must stay the same. Instead a Guest links to their own User: Apple and Google through `/link-social` with the ID token from the native sign-in sheet (no OAuth redirect, no client secret), email through the email OTP plugin's change-email flow (`/email-otp/request-email-change`, `/email-otp/change-email`), a one-time code instead of a password. A User stops being a Guest (`is_guest = false`) as soon as they have a linked account or a verified email.

When the identity or email already belongs to another User, linking answers 409 and the app asks whether to switch to that User. Switching signs in with the same ID token or code (`/sign-in/social`, `/sign-in/email-otp`); the anonymous plugin then deletes the Guest and we delete the Guest's Household with it. There is never a merge. This one flow also covers a new device: its fresh Guest tries to link, gets 409, and switches. Signing in never creates a User (`disableImplicitSignUp`, email OTP `disableSignUp`), so a User only ever starts as a Guest.

Emails go through Resend's HTTP API, keyed by `RESEND_API_KEY`; without the key the API logs the code outside production and sends nothing in production.

## Consequences

- Asking to link an email that belongs to another User sends a sign-in code instead of a change-email code, and only a correct code reveals that the email is taken: no email enumeration.
- Switching discards whatever the Guest created on that device. The app says so before the person confirms.
- Apple and Google client IDs are configuration, not secrets, but are kept as GitHub secrets like the rest; see `docs/sign-in.md`.
