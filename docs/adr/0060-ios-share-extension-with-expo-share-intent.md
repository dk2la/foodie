# The iOS share extension comes from expo-share-intent too

On iOS Foodie App is in the share sheet for links and text, and sharing starts an Import, as on Android (ADR 0054). The same `expo-share-intent` (9.x for SDK 58) does it: with iOS on, its config plugin adds a share extension target (`FoodieShare`, `com.foodie.app.ShareExtension`, shown as "Foodie Share") at prebuild, with no Swift in the repo, so the app stays managed (CNG) as in ADR 0035. One plugin entry in `app.config.ts` holds both platforms' options, because the plugin runs only once.

The extension has no UI of its own: it saves what was shared in the App Group `group.com.foodie.app` (the one `expo-widgets` already uses, ADR 0035) and opens the app with `foodie://dataUrl=…`. In the app nothing differs from Android: `useShareIntentImport` reads the share from the native module and `importRouteForShare` (`src/lib/share-intent.ts`) routes it — a link to Import, which starts Site Import or video AI Import at once; text without a link to AI Import, prefilled. `app/+native-intent.tsx` sends the `dataUrl=` link to `/`, so the router never shows "not found" for it.

- Activation rules: one web URL, one web page, or text. Images and files are not offered.
- The import runs in the app for the User (a Guest until signed in), not in the extension: the extension has no session and no network code.

Considered: `expo-share-extension` (a React Native view inside the extension: a second JS bundle and the extension's memory limit, more than "open the app"), `@bacons/apple-targets` (Swift in the repo and our own App Group handoff), a hand-written config plugin (most code to maintain).

## Consequences

- The iOS build has another target with its own bundle ID and provisioning profile. EAS creates them from `extra.eas.build.experimental.ios.appExtensions` (where the plugin lists it next to `ExpoWidgetsTarget`), but only in an interactive credentials run; see `docs/mobile-builds.md` (Share extension).
- The extension's IDs are fixed strings in `app.config.ts` next to the widget's; keep them in step with `ios.bundleIdentifier`.
- Only an EAS build proves the native side; locally `npx expo config --type introspect` shows both extensions in `appExtensions` and one App Group.
