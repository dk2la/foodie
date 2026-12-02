# Mobile builds (EAS)

iOS and Android builds run on EAS Build servers, started by `.github/workflows/eas-build.yml`. Nothing is built on a local machine.

- Every push to `master` builds the `production` profile for both platforms.
- Actions → EAS Build → Run workflow starts any profile (`development`, `preview`, `production`) for one or both platforms.
- The workflow has no `pull_request` trigger, so fork PRs never see the secrets. Without `EXPO_TOKEN` it skips and passes.
- It starts the builds with `--no-wait`; follow them and download/install from expo.dev → project → Builds.

## Profiles (`apps/mobile/eas.json`)

| Profile | What | Distribution | EAS environment |
| --- | --- | --- | --- |
| `development` | Dev client (`expo-dev-client`), loads JS from `expo start` | internal (APK / ad hoc iOS) | `development` |
| `preview` | Release build for testers | internal (APK / ad hoc iOS) | `preview` |
| `production` | Store build (AAB / App Store), build number auto-incremented on EAS | store | `production` |

The app version (`version` in `apps/mobile/app.config.ts`) is set by hand on release PRs; build numbers live on EAS (`appVersionSource: remote`).

## API URL

The app reads the API from `EXPO_PUBLIC_API_URL` (fallback `http://localhost:8080` for local dev). The value lives in the GitHub repository variable `EXPO_PUBLIC_API_URL`; before each build the workflow copies it into the EAS environment of the profile (`eas env:set`), and the build bakes it in. It is the Cloud Run URL of `foodie-api` (see `docs/deploy.md`):

```sh
gcloud run services describe foodie-api --region us-central1 --format 'value(status.url)'
```

## One-time setup (owner)

1. **Expo account.** Sign up at expo.dev (free plan is enough to start).
2. **EAS project.** On your machine (this is not a build):
   ```sh
   cd apps/mobile
   npx eas-cli login
   npx eas-cli init
   ```
   The config is dynamic (`app.config.ts`), so `eas init` prints the project ID instead of writing it. Put it into `EAS_PROJECT_ID` in `apps/mobile/app.config.ts` (or give it to Claude). It is not a secret.
3. **`EXPO_TOKEN` secret.** expo.dev → Account settings → Access tokens → create a token (a robot user token is best), then `gh secret set EXPO_TOKEN`.
4. **`EXPO_PUBLIC_API_URL` variable.** `gh variable set EXPO_PUBLIC_API_URL --body https://foodie-api-xxxxx.a.run.app`
5. **Apple credentials** (needs the Apple Developer Program, $99/year). CI builds run `--non-interactive`, so EAS must already hold the credentials. Either:
   - expo.dev → Account settings → Credentials → add an App Store Connect API key (Admin or App Manager role) so EAS can create certificates and profiles itself; or
   - run `npx eas-cli credentials -p ios` once in `apps/mobile` and let it create the distribution certificate and provisioning profiles.
   For `development` / `preview` (ad hoc) builds, register test devices with `npx eas-cli device:create`.
6. **Android credentials.** Run `npx eas-cli credentials -p android` once and let EAS generate the upload keystore (kept on EAS; download a backup). Store submission later needs a Google Play service account key, added on expo.dev (not in this repo).

Nothing above goes into the repository except the project ID.

## Bundle identifier

`ios.bundleIdentifier` and `android.package` in `app.config.ts` are placeholders (`com.foodie.app`). The final identifier is chosen in issue #78; set it before creating the Apple App ID and the Play Console app, since it cannot change after the first store upload.

## Check a build

Install a `preview` build on a device (expo.dev build page → QR code), open the app: the home screen shows the API health check from the deployed API.

On Android, also check the ongoing Step Timer notification listed in ADR 0037 (it is native code that is only compiled on EAS).
