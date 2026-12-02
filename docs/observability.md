# Observability: Sentry and PostHog

Crashes and errors go to Sentry; product events go to PostHog. Both are tied to the User by the User's opaque id only.

## What is sent

- **Never** personal or health data: no names, emails, free text, body measurements, goals, allergies or Nutrition targets. The only User identifier is the id.
- Sentry runs with `sendDefaultPii: false`. The API also strips request bodies, headers, cookies and query strings and keeps only `user.id` (`apps/api/src/observability.ts`).
- PostHog runs with GeoIP lookup disabled.
- Every product event is listed with its properties in `AnalyticsEvents` (`packages/shared/src/analytics.ts`). Add an event there first; `track` accepts nothing else.

## When it is on

| | Mobile app | API |
| --- | --- | --- |
| Sentry | release build (`!__DEV__`) with `EXPO_PUBLIC_SENTRY_DSN` | `NODE_ENV=production` with `SENTRY_DSN` |
| PostHog | release build with `EXPO_PUBLIC_POSTHOG_KEY` | `NODE_ENV=production` with `POSTHOG_KEY` (API and import worker) |

So tests, local development, CI and forks send nothing: there are no keys there.

Release: the API reports the git commit (`GIT_COMMIT`, baked into the image). The app reports `com.foodie.app@<version>+<build number>`, which Sentry sets itself.

## Code

- API: `initSentry` runs in `server.ts`; `reportError` is the Hono error handler (reports, then answers 500 without details); `analytics.track(userId, event, properties)` sends server-side events.
- App: `src/lib/observability.ts` starts both SDKs; the root layout is wrapped with `withErrorReporting`. Use `track(event, properties)` for events, `identifyUser(userId)` once the User is known (Guest session), `forgetUser()` on sign-out.

## Import success rate

Every Import sends `import_finished { source, succeeded, error }` with `source` one of `site`, `youtube`, `tiktok`, `instagram`, `text` (ADR 0054). To watch for a platform that stopped working, create a PostHog Trends insight on `import_finished` broken down by `source`, with formula `A / B` where A counts events with `succeeded = true` and B counts all; optionally add an alert when a source drops.

## Owner setup

1. Sentry (free Developer plan): create an organization and two projects, `foodie-mobile` (React Native) and `foodie-api` (Node.js). Copy each DSN. Create an organization auth token (Settings → Auth Tokens) for source map upload.
2. PostHog (free tier): create a project; copy the project API key (`phc_...`) and note the region host (`https://us.i.posthog.com` or `https://eu.i.posthog.com`).
3. Add GitHub Actions repository secrets (`gh secret set NAME`):

| Secret | Used by | Value |
| --- | --- | --- |
| `SENTRY_DSN_API` | `deploy-api.yml` → Cloud Run `SENTRY_DSN` | DSN of `foodie-api` |
| `POSTHOG_KEY` | `deploy-api.yml`, `deploy-worker.yml` → Cloud Run; EAS build → `EXPO_PUBLIC_POSTHOG_KEY` | `phc_...` |
| `POSTHOG_HOST` | `deploy-api.yml`, `deploy-worker.yml` → Cloud Run; EAS build → `EXPO_PUBLIC_POSTHOG_HOST` | e.g. `https://eu.i.posthog.com` (optional, defaults to US) |
| `SENTRY_DSN_MOBILE` | EAS build → `EXPO_PUBLIC_SENTRY_DSN` | DSN of `foodie-mobile` |
| `SENTRY_AUTH_TOKEN` | EAS build (source map upload) | organization auth token |
| `SENTRY_ORG` | EAS build → `SENTRY_ORG` | organization slug |
| `SENTRY_PROJECT_MOBILE` | EAS build → `SENTRY_PROJECT` | `foodie-mobile` |

All of them are optional: without them deploys and builds still pass, with reporting off.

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
