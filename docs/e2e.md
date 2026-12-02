# E2E tests (Maestro)

Flows live in `apps/mobile/.maestro` and run only in CI, `.github/workflows/e2e.yml` (ADR 0060): nightly, from Actions → E2E → Run workflow, and on every PR into `master`. Never on a developer machine.

| Flow | Covers |
| --- | --- |
| `1-guest-onboarding-catalog` | First launch as a Guest, onboarding with a diet and consent, the Catalog filtered by the Health Profile |
| `2-recipe-cooking-mode-timer` | Catalog Recipe → Fork → Cooking Mode → a Step Timer started, paused, still shown on the next Step |
| `3-plan-shopping-offline` | Add to Meal Plan → build the Shopping List → check an item in airplane mode; it stays checked after a restart offline |
| `4-pro-gate` | A Guest tapping a Pro feature (new Nutritionist Conversation) stays out |

`subflows/` holds steps shared by the flows (start as a fresh Guest, open the seeded "Shakshuka").

## What the job does

1. Starts Postgres, builds the API, runs `products:import` and `catalog:seed`, starts the API on port 8080.
2. Makes a release APK with `EXPO_PUBLIC_API_URL=http://10.0.2.2:8080` (the emulator's name for the runner) and cleartext HTTP allowed.
3. Boots an API 34 emulator and runs `run-on-emulator.sh`: installs the APK and runs every flow.
4. Uploads `maestro-results`: JUnit report, screenshots and Maestro logs, logcat and the API log.

## Writing flows

- Tap English UI text (`apps/mobile/src/i18n/locales/en.json`); add a `testID` only where text is ambiguous, e.g. list rows.
- Every flow starts from a fresh install (`subflows/start-as-guest.yaml` or `clearState: true`), so flows do not depend on each other.
- The E2E build has no RevenueCat key, so the paywall itself is not shown; purchases are checked by hand on a `preview` build (docs/pro.md).
