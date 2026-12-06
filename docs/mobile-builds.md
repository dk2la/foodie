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

The app reads the API from `EXPO_PUBLIC_API_URL` (fallback `http://localhost:8080` for local dev). The value lives in the GitHub repository variable `EXPO_PUBLIC_API_URL`; before each build the workflow copies it into the EAS environment of the profile (`eas env:set`), and the build bakes it in. It is the API address the Deploy workflow prints, `https://<id>.cloudfront.net` (`ApiUrl`, see `docs/deploy.md` step 6).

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
4. **`EXPO_PUBLIC_API_URL` variable.** `gh variable set EXPO_PUBLIC_API_URL --body https://<id>.cloudfront.net` (`docs/deploy.md` step 6)
5. **Apple credentials** (needs the Apple Developer Program, $99/year). CI builds run `--non-interactive`, so EAS must already hold the credentials. Either:
   - expo.dev → Account settings → Credentials → add an App Store Connect API key (Admin or App Manager role) so EAS can create certificates and profiles itself; or
   - run `npx eas-cli credentials -p ios` once in `apps/mobile` and let it create the distribution certificate and provisioning profiles.
   For `development` / `preview` (ad hoc) builds, register test devices with `npx eas-cli device:create`.
6. **Android credentials.** Run `npx eas-cli credentials -p android` once and let EAS generate the upload keystore (kept on EAS; download a backup). Store submission later needs a Google Play service account key, added on expo.dev (not in this repo).

Nothing above goes into the repository except the project ID and the App Store Connect app ID.

## TestFlight

Every push to `master` builds iOS with the `production` profile and submits it to TestFlight (`--auto-submit`). The submission uses `submit.production.ios.ascAppId` in `eas.json` (App Store Connect → the app → App Information → Apple ID; not a secret) and the App Store Connect API key stored on EAS. Testers are managed in App Store Connect → TestFlight.

Android is not built on push until there is a test device; start it by hand from the Actions tab (EAS Build → platform `android` or `all`). Submission to Google Play is not set up.

## Bundle identifier

`ios.bundleIdentifier` and `android.package` in `app.config.ts` are placeholders (`com.dk2la.foodie`). The final identifier is chosen in issue #78; set it before creating the Apple App ID and the Play Console app, since it cannot change after the first store upload.

## Check a build

Install a `preview` build on a device (expo.dev build page → QR code), open the app: the home screen shows the API health check from the deployed API.

On Android, also check the ongoing Step Timer notification listed in ADR 0042 (it is native code that is only compiled on EAS).

## Live Activity (iOS, ADR 0035)

The iOS build has a second target, the WidgetKit extension `ExpoWidgetsTarget` (bundle ID `com.dk2la.foodie.ExpoWidgetsTarget`), and both targets use the App Group `group.com.dk2la.foodie`. `expo-widgets` adds them at prebuild and lists the extension in `extra.eas.build.experimental.ios.appExtensions`, so EAS creates the extension's App ID, App Group and provisioning profile along with the app's. If a non-interactive CI build fails on credentials, run `npx eas-cli credentials -p ios` once in `apps/mobile` (or `npx eas-cli build -p ios` interactively) so EAS can set up the new target.

Check on the first iOS EAS build (it cannot be checked locally; there are no native builds on the owner's Mac):

1. The build passes: the extension target compiles and is signed, and the build log shows no `ExpoWidgetsTarget` or App Group errors.
2. On an iPhone with a Dynamic Island (iOS 16.2+), start a Step Timer: a Live Activity appears on the lock screen with the Recipe title, "Step N" and a countdown; the compact Dynamic Island shows a timer icon and the countdown; long-press shows the expanded view.
3. Lock the phone (or kill the app): the countdown keeps ticking.
4. Start two or more timers: they are listed soonest first; with four or more, "+N more" shows. Pause one: it shows frozen with "Paused".
5. Cancel all timers in the app: the Live Activity goes away at once.
6. Let the last timer run out with the app in the background: the activity says "Time's up". Open the app: it ends and leaves the lock screen after a while.
7. Settings → Foodie → Live Activities off: timers and notifications still work, no Live Activity, no error.
8. The Android build is unchanged (no Live Activity, no crash at launch).

## Push notifications (ADR 0057)

The API pushes "Recipe imported" / "Import didn't work" through the Expo Push Service. The server needs no credentials; the devices need these, set up once by the owner (none of them goes into the repository):

1. **EAS project id** in `app.config.ts` (step 2 of the one-time setup). Without it the app registers no push token.
2. **iOS: APNs key.** Run `npx eas-cli credentials -p ios` in `apps/mobile` → production → Push Notifications → set up a push key (EAS can create it with the App Store Connect API key from step 5). It stays on EAS.
3. **Android: Firebase.** In the Firebase console create a project and add an Android app with the package from `app.config.ts`.
   - Download `google-services.json` and store it as a GitHub secret: `gh secret set GOOGLE_SERVICES_JSON < google-services.json` (then delete the local file). The EAS Build workflow passes it to the build as a file env var; without it Android gets no push token.
   - Project settings → Service accounts → generate a private key (FCM V1), then `npx eas-cli credentials -p android` → production → Google Service Account → FCM V1 → upload it. It stays on EAS.
4. **Optional: enhanced push security.** expo.dev → project → Settings → Push notifications → enable it, create an access token, and `gh secret set EXPO_ACCESS_TOKEN`. The worker deploy passes it to the worker, which sends the pushes. Without the setting, the secret is not needed.

Check on a `preview` build: start a video AI Import, allow notifications when asked, leave the app; a push arrives in the UI language and tapping it opens the Import Draft. A failed import's push opens Recipes.

## Share extension (iOS, ADR 0060)

The iOS build has a third target, the share extension `FoodieShare` (bundle ID `com.dk2la.foodie.ShareExtension`, display name "Foodie Share"), on the same App Group `group.com.dk2la.foodie`. `expo-share-intent` adds it at prebuild and lists it in `extra.eas.build.experimental.ios.appExtensions` next to `ExpoWidgetsTarget`, so EAS creates its App ID and provisioning profile like the widget's. A non-interactive CI build cannot create them: after this target lands, run `npx eas-cli credentials -p ios` once in `apps/mobile` (or one interactive `npx eas-cli build -p ios`) so EAS sets up the new target, then CI builds work again.

Check on the first iOS EAS build with the share extension:

1. The build passes: both extension targets compile and are signed; no `FoodieShare` or App Group errors in the log.
2. Safari → Share on a recipe page: Foodie is in the share sheet (it may need "More" → enable once). Tapping it opens Foodie on Import saying it was received, the link prefilled, and Site Import starts; the Import Draft opens.
3. Share a YouTube/TikTok/Instagram video link: Import opens and starts the video AI Import (or the paywall when no Trial Imports are left).
4. Share plain recipe text (Notes → select → Share): AI Import opens with the text prefilled.
5. Share while Foodie is closed (cold start) and while it is open in the background: both land on Import once, not twice; going back leads into the app.
6. Live Activity and Recipe Links (`/r/<id>`) still work.

## RevenueCat stays on version 11

`react-native-purchases` and `react-native-purchases-ui` 12 install on iOS only through Swift Package Manager; this app's iOS build uses CocoaPods, and their 12.x pods are not on CocoaPods trunk, so `pod install` fails. Keep both on 11.x until the app moves to SPM.
