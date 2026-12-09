# Deleting an account on the website takes an email code

The PRD lets a User delete their account without the app, and the stores ask for a web link to do it. Until now the website only offered an email request that the owner handled by hand.

Now the website's deletion page asks for the account's email and a one-time code. Two public API endpoints back it:

- `POST /account-deletion/code` sends the code, using the email one-time-code sign-in's own `sign-in` code, to an email that an account has linked and verified. It answers `{ sent: true }` either way, so the page doesn't reveal which emails have accounts.
- `POST /account-deletion/confirm` signs in with that code (which uses it up and counts wrong tries toward its attempt limit), then runs the same `deleteAccount` as `DELETE /me` (ADR 0017): RevenueCat, photos, used Trial Imports (ADR 0068), then the rows.

Both are rate-limited in Postgres (`rate_limits`, fixed one-hour windows): 3 codes per email and 10 requests per IP address, taken from CloudFront's `CloudFront-Viewer-Address`. Keys are stored as SHA-256 hashes and rows are pruned after a day. CORS allows any origin for `POST` without credentials; the code is what proves ownership.

A User who signed in only with Apple or Google has no email the API can send a code to. The page tells them to delete in the app or send an email request, as before.

Rejected: a magic link, which needs a page on the API's domain and is easier to open by mistake from a mail scanner; deleting from the page with an Apple or Google sign-in, which needs the web sign-in flows the app doesn't use.
