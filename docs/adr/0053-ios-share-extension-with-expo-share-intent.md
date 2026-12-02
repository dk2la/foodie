# The iOS share extension is built with expo-share-intent

On iOS, Foodie App is in the share sheet for links and text, and sharing starts an Import. It is built with `expo-share-intent` (maintained, a release per Expo SDK; 9.x for SDK 58): its config plugin adds a share extension target (`FoodieShare`, `com.foodie.app.ShareExtension`) at prebuild, with no Swift in the repo, so the app stays managed (CNG) as in ADR 0035. The extension has no UI of its own: it saves what was shared in the App Group `group.com.foodie.app` (the one `expo-widgets` already uses) and opens the app with `foodie://dataUrl=…`. In the app, `ShareIntentProvider` (root layout) reads the share from the native module, and `src/lib/share-intent.ts` routes it:

- a link, alone or inside the text → the Import screen with it prefilled, and the import starts at once: Site Import for a recipe page, video AI Import for YouTube/TikTok/Instagram (Pro or a Trial Import, else the paywall);
- text without a link → AI Import with the text prefilled (the user taps Create, since it spends a Trial Import);
- files are not accepted (the activation rules allow only web URLs, web pages and text).

`app/+native-intent.tsx` sends the extension's `dataUrl=` link to `/` so the router never shows "not found" for it.

The import runs in the app for the signed-in User (or Guest), not in the extension: the extension has no session and no network code, and the Import screen already shows progress, the AI Import offer and errors.

The same library also covers the Android share target (#69, intent filters on the main activity); here Android is off (`disableAndroid`), and #69 turns it on using the same handler.

Considered: `expo-share-extension` (a React Native view inside the extension: a second JS bundle and memory limits, more than "open the app"), `@bacons/apple-targets` (Swift files in the repo and our own App Group handoff), a hand-written config plugin (most code to maintain).

## Consequences

- The iOS build has another target with its own bundle ID and provisioning profile. EAS creates it from `appExtensions`, but only in an interactive credentials run; see `docs/mobile-builds.md` (Share extension).
- The extension's IDs are fixed strings in `app.config.ts` next to the widget's; keep them in step with `ios.bundleIdentifier`.
- Only an EAS build proves the native side; `npx expo config --type introspect` shows both extensions in `appExtensions` and one App Group.
