# Observability: Sentry and PostHog

Crashes and errors go to Sentry; product events go to PostHog. Both are tied to the User by the User's opaque id only.

## What is sent

- **Never** personal or health data: no names, emails, free text, body measurements, goals, allergies or Nutrition targets. The only User identifier is the id.
- Sentry runs with `sendDefaultPii: false`. The API also strips request bodies, headers, cookies and query strings and keeps only `user.id` (`apps/api/src/observability.ts`).
- PostHog runs with GeoIP lookup disabled.
- Every product event is listed with its properties in `AnalyticsEvents` (`packages/shared/src/analytics.ts`). Add an event there first; `track` accepts nothing else.

## Product events

Sent by the API (and the import worker) where the server knows (ADR 0058), by the app otherwise. Ids only: `household_id` is the opaque Household id.

| Event | From | Properties | When |
| --- | --- | --- | --- |
| `app_opened` | app | — | app start |
| `onboarding_completed` | app | — | last onboarding step done (answers are never sent) |
| `cooking_mode_started` | app | — | Cooking Mode opened |
| `paywall_shown` | app | `feature` | a Pro feature asked for the paywall (`profile`: Get Pro button) |
| `paywall_closed` | app | `feature`, `outcome` | paywall closed: `purchased`, `restored`, `cancelled`, `error`, `unavailable`, `already-pro` |
| `recipe_created` | API | `household_id`, `source` (`manual` or an import source) | Personal Recipe created or confirmed from an Import Draft |
| `planned_meal_added` | API | `household_id` | Planned Meal added (not on offline replays of the same one) |
| `shopping_list_generated` | API | `household_id`, `days`, `items` | `PUT /shopping-list` |
| `import_finished` | API, worker | `source` (`site`, `text`, `youtube`, `tiktok`, `instagram`, `video`), `outcome` | `draft` on success, else the failure (`no_recipe`, `video_unavailable`, `quota_exceeded`, a page fetch reason, ...) |
| `pro_purchased` | API (RevenueCat webhook) | `trial` | `INITIAL_PURCHASE` |
| `pro_renewed` | API (RevenueCat webhook) | `trial_conversion` | `RENEWAL` |
| `pro_expired` | API (RevenueCat webhook) | — | `EXPIRATION` |
| `ai_request` | API (AI gateway) | `task`, `model`, `cost_usd`, `input_tokens`, `output_tokens` | every paid model call, as logged in `ai_requests` |

Nutritionist use is `ai_request` with `task = 'nutritionist'`.

## Metrics in PostHog (owner setup)

Create a dashboard "Product metrics" in PostHog with these insights. SQL insights: Product analytics → New insight → SQL.

1. **Weekly Households with an active Meal Plan** (SQL):
   ```sql
   SELECT toStartOfWeek(timestamp, 1) AS week, count(DISTINCT properties.household_id) AS households
   FROM events WHERE event = 'planned_meal_added' AND timestamp > now() - INTERVAL 12 WEEK
   GROUP BY week ORDER BY week
   ```
2. **Weekly Shopping List generations**: Trends, `shopping_list_generated`, Total count, interval Week. Add a second series with Unique users. (Households: the SQL above with `shopping_list_generated`.)
3. **Conversion to Pro**: Funnel `paywall_shown` → `pro_purchased`, conversion window 1 day, broken down by `feature`. Also Trends of `pro_purchased` (unique users, weekly) divided by weekly active users (Trends → formula `A / B`, A = `pro_purchased` unique users, B = `app_opened` unique users). Trial conversion: `pro_renewed` where `trial_conversion = true` vs `pro_purchased` where `trial = true`.
4. **AI cost per User** (SQL):
   ```sql
   SELECT toStartOfMonth(timestamp) AS month, sum(toFloat(properties.cost_usd)) AS cost_usd,
     count(DISTINCT distinct_id) AS users, cost_usd / users AS cost_per_user
   FROM events WHERE event = 'ai_request'
   GROUP BY month ORDER BY month
   ```
   Per task: add `properties.task` to the `SELECT` and `GROUP BY`. Top spenders: group by `distinct_id` and order by cost.
5. **Import success rate per source** (SQL):
   ```sql
   SELECT properties.source AS source, countIf(properties.outcome = 'draft') / count() AS success_rate, count() AS imports
   FROM events WHERE event = 'import_finished' AND timestamp > now() - INTERVAL 7 DAY
   GROUP BY source
   ```
6. **Activation funnel**: Funnel `onboarding_completed` → `recipe_created` or `planned_meal_added` → `shopping_list_generated`, window 7 days.
7. **Cooking Mode**: Trends, `cooking_mode_started`, unique users, weekly.

The cost log itself is the source of truth for AI cost (`ai_requests`, ADR 0008). Per User for the current month, in Postgres:

```sql
SELECT user_id, sum(cost_usd) AS cost_usd, count(*) AS requests
FROM ai_requests WHERE created_at >= date_trunc('month', now())
GROUP BY user_id ORDER BY cost_usd DESC;
```

## When it is on

| | Mobile app | API |
| --- | --- | --- |
| Sentry | release build (`!__DEV__`) with `EXPO_PUBLIC_SENTRY_DSN` | `NODE_ENV=production` with `SENTRY_DSN` |
| PostHog | release build with `EXPO_PUBLIC_POSTHOG_KEY` | `NODE_ENV=production` with `POSTHOG_KEY` |

So tests, local development, CI and forks send nothing: there are no keys there.

Release: the API reports the git commit (`GIT_COMMIT`, set on the Lambdas by each deploy). The app reports `com.dk2la.foodie@<version>+<build number>`, which Sentry sets itself.

## Code

- API: `initSentry` runs in `server.ts`; `reportError` is the Hono error handler (reports, then answers 500 without details); `analytics.track(userId, event, properties)` sends server-side events and never throws.
- App: `src/lib/observability.ts` starts both SDKs; the root layout is wrapped with `withErrorReporting`. Use `track(event, properties)` for events, `identifyUser(userId)` once the User is known (Guest session), `forgetUser()` on sign-out.

## Owner setup

1. Sentry (free Developer plan): create an organization and two projects, `foodie-mobile` (React Native) and `foodie-api` (Node.js). Copy each DSN. Create an organization auth token (Settings → Auth Tokens) for source map upload.
2. PostHog (free tier): create a project; copy the project API key (`phc_...`) and note the region host (`https://us.i.posthog.com` or `https://eu.i.posthog.com`).
3. Add GitHub Actions repository secrets (`gh secret set NAME`):

| Secret | Used by | Value |
| --- | --- | --- |
| `SENTRY_DSN_API` | `deploy.yml` → API and worker Lambdas `SENTRY_DSN` | DSN of `foodie-api` |
| `POSTHOG_KEY` | `deploy.yml` → API and worker Lambdas; EAS build → `EXPO_PUBLIC_POSTHOG_KEY` | `phc_...` |
| `POSTHOG_HOST` | `deploy.yml` → API and worker Lambdas; EAS build → `EXPO_PUBLIC_POSTHOG_HOST` | e.g. `https://eu.i.posthog.com` (optional, defaults to US) |
| `SENTRY_DSN_MOBILE` | EAS build → `EXPO_PUBLIC_SENTRY_DSN` | DSN of `foodie-mobile` |
| `SENTRY_AUTH_TOKEN` | EAS build (source map upload) | organization auth token |
| `SENTRY_ORG` | EAS build → `SENTRY_ORG` | organization slug |
| `SENTRY_PROJECT_MOBILE` | EAS build → `SENTRY_PROJECT` | `foodie-mobile` |

All of them are optional: without them deploys and builds still pass, with reporting off.

Server logs (everything the API and the worker print) are in CloudWatch → Log groups in `eu-north-1`, one `/aws/lambda/...` group per function, with a bounded retention (`docs/deploy.md`). Lambda freezes an instance after the response, so the server waits for Sentry to send an error report and sends each PostHog event right away instead of batching them.

## EAS builds

Before each build, `eas-build.yml` copies these from GitHub secrets into the EAS environment of the profile (`eas env:set`), skipping any that are not set (see `docs/mobile-builds.md`):

| Build variable | From secret |
| --- | --- |
| `EXPO_PUBLIC_SENTRY_DSN` | `SENTRY_DSN_MOBILE` |
| `EXPO_PUBLIC_POSTHOG_KEY` | `POSTHOG_KEY` |
| `EXPO_PUBLIC_POSTHOG_HOST` | `POSTHOG_HOST` |
| `SENTRY_AUTH_TOKEN` | `SENTRY_AUTH_TOKEN` (visibility `secret`) |
| `SENTRY_ORG` | `SENTRY_ORG` |
| `SENTRY_PROJECT` | `SENTRY_PROJECT_MOBILE` |

`app.config.ts` reads them at build time. Without `SENTRY_AUTH_TOKEN` the Sentry plugin skips the source map upload instead of failing the build.
