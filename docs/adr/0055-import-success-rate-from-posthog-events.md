# Import success rate per source comes from PostHog events

ADR 0010 expects Instagram and TikTok to break video import now and then, so the owner must see the success rate per source (site, YouTube, TikTok, Instagram, pasted text) and notice a drop.

Every Import sends one PostHog server event when it finishes, `import_finished { source, succeeded, error }` (`AnalyticsEvents` in `packages/shared/src/analytics.ts`): the API sends it for a Site Import (a draft, `no_recipe`, or `page_unavailable`), and whoever finishes an AI Import job sends it — the import worker for a run, the API for a job that never reached the queue or timed out. It goes out after the job's own conditional update, so a repeated delivery or a second look at a lost job records nothing more. The event carries no link and no text, only the source, the outcome and the User's opaque id. The worker gets `POSTHOG_KEY` and `POSTHOG_HOST` like the API. The owner reads the rate in a PostHog insight: `import_finished` broken down by `source`, with `succeeded = true` divided by all.

Pasted text counts as `text` even when it was pasted after a video or page failed, so a platform that blocks reading shows up as failures of that platform, and the rescue shows up as text imports. A link that is not a link (400) is the user's typo, not an Import, and is not counted.

## Considered options

- Count from `import_jobs`: those rows cascade from their User and Household (ADR 0017) and are deleted when dismissed, and Site Import stores no job, so the counts would shrink over time and miss the site source.
- An anonymous daily counts table like `ai_spend_days` (ADR 0029) plus an owner-only endpoint or report: survives account deletion, but needs a migration, an owner credential the API does not have yet, and a page to look at, while PostHog already has the charts and alerts.

## Consequences

- Without `POSTHOG_KEY` nothing is recorded; the imports themselves work the same.
- Sending is awaited (Cloud Run throttles the CPU after the response) and never fails the Import: a lost event is logged and reported to Sentry.
