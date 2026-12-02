# E2E with Maestro on an Android emulator on GitHub-hosted runners

The key flows are Maestro flows in `apps/mobile/.maestro`, run by `.github/workflows/e2e.yml` on one `ubuntu-latest` runner: a Postgres service, the API built from the same commit and seeded with the Products and Catalog Recipes, a release Android build made on the runner with `expo prebuild` and Gradle (x86_64 only), and an Android emulator (KVM) that reaches the API at `10.0.2.2`. It runs nightly, by hand and on PRs into `master`; develop CI does not wait for it.

No secret is involved: the API gets a throwaway auth secret, and the build has no Sentry, PostHog, RevenueCat or Google keys. So the workflow is safe on any PR, including forks, and needs no owner setup.

## Considered options

- EAS Workflows with `maestro` jobs on EAS servers: the documented Expo path, and it covers iOS too. It needs the EAS project and `EXPO_TOKEN` (not set up yet), counts against the EAS plan's build minutes, and the app would need an API reachable from EAS: a staging deployment with seeded data instead of a database that lives and dies with the run.
- The iOS simulator on a `macos` runner: free for a public repo, but an iOS build there is slow and the Live Activity widget target needs signing setup. Left for later; most flows are shared code.
- The deployed API: shared state between runs and a dependency on a deploy that may not have happened.

## Consequences

- Only Android is covered. iOS-only code (Live Activity, Sign in with Apple) is not.
- The E2E build allows cleartext HTTP (patched into the manifest after prebuild in the workflow); store builds are unchanged.
- The RevenueCat paywall is not drawn in the E2E build (no key, no store on the emulator): the Pro flow checks that the Pro gate keeps a Guest out.
- A run takes ~40-60 minutes, mostly the Gradle build and the emulator boot.
- Screens carry `testID`s only where text alone is ambiguous; flows otherwise tap the English UI text.
