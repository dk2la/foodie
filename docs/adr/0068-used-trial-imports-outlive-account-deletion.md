# Used Trial Imports outlive account deletion under a hash of each sign-in

Trial Imports are five for life per person (ADR 0008, ADR 0049), but they were counted on the User row, which account deletion removes (ADR 0017). Deleting the account and linking the same Apple, Google or email sign-in again gave five new ones.

Now account deletion keeps the User's used Trial Imports in `used_trial_imports`, under a one-way hash of each sign-in they had linked: Apple `sub`, Google `sub`, and the verified email trimmed and lowercased. The hash is an HMAC-SHA256 with the server secret `TRIAL_IMPORT_HMAC_SECRET` (a GitHub Actions secret passed by the deploy workflow), so the table can't be matched to a person without the secret, and deletion still removes the identity itself. When a sign-in is linked, the highest remembered count for any of the User's sign-ins is applied, unless the User has already used more.

- **Guests.** A Guest who never linked a sign-in has nothing to hash: deleting it keeps nothing, and a reinstall still starts a fresh Guest with five (out of scope, no device id).
- **Shared table.** `used_trial_imports` holds no User, so it is listed in `SHARED_TABLES` and account deletion leaves it alone.
- **Off without the secret.** Without `TRIAL_IMPORT_HMAC_SECRET` nothing is kept or applied, and the API warns at startup.
- **Changing the secret** makes every kept count unmatchable; keep it as long as the table matters.

Rejected: keeping the plain identity, which would keep personal data after deletion; a hash without a secret, which anyone could compute from a known email.
