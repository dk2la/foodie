# Trial Imports are a counter on the User, taken at start and given back on failure

AI Import needs Pro, except for 5 lifetime Trial Imports per User (ADR 0008). The count is `users.trial_imports_used`. Every route that starts an AI Import (text now, video link next) sits behind `aiImportAccess`, which lets through Pro (or the feature made free by `FREE_FEATURES`) and a User with Trial Imports left, and answers 403 `pro_required` to anyone else, so the app shows the paywall. The route stores its job with `insertImportJob`, which for a User without Pro takes a Trial Import in the same transaction with `UPDATE users SET trial_imports_used = trial_imports_used + 1 WHERE trial_imports_used < 5`. Postgres re-checks the condition after the row lock, so concurrent starts never take a sixth; the loser answers 403 `pro_required` and stores no job. The job remembers it was a trial (`import_jobs.trial`).

Only a successful import uses up a Trial Import: when a trial job fails (model error, no recipe, Quota or AI Budget reached, or lost with its instance), the same transaction that marks it `failed` gives the Trial Import back. A ready job keeps it, even if its Import Draft is later discarded. A lost job is marked failed the next time the app asks about it. Pro imports never touch the count. `GET /me` returns `trialImportsLeft`; the app shows it to free users on the AI Import screen and opens the paywall instead of starting when none are left.

## Considered options

- Taking the Trial Import only when the job succeeds: several jobs started at once with one Trial Import left would all succeed, giving more than 5.
- Counting trial jobs in `import_jobs`: ties the count to keeping every job row forever and needs a lock to count and insert atomically.
- Counting per device: needs a device identity we don't have (DeviceCheck, Play Integrity).

## Consequences

- The count is per User (ADR 0003). Deleting the account deletes it, so a Guest who deletes the account and starts over gets 5 again; AI Quotas still cap the cost. A device-bound check can be added later without changing the routes.
- Linking a sign-in method keeps the User (ADR 0021), so it keeps the count.
