# Sharing to the app uses expo-share-intent

On Android Foodie App is a share target: a link or text shared from another app (a browser, YouTube, TikTok, Instagram, Notes) opens Import. The share sheet needs an `ACTION_SEND` intent filter on the main activity, and the app needs the shared `EXTRA_TEXT`, which Expo's linking does not expose (a send intent has no URL). We use `expo-share-intent` (config plugin + small native module) instead of a local module: it adds the `text/*` filter, reads the intent on cold and warm start, and the same library can later add the iOS share extension (`disableIOS: true` until then), so both platforms share one JS handler.

The handler is split in two: `importRouteForShare` (`apps/mobile/src/lib/share-intent.ts`, pure, tested) decides where a share goes, and `useShareIntentImport` (mounted once in the root layout) pushes that route and clears the share.

- A link (the first `http(s)` link in the text, or the link the library found) opens Import with it, which starts at once: a recipe-site link goes to Site Import, a YouTube, TikTok or Instagram link to video AI Import (Pro or a Trial Import, otherwise the paywall).
- Text without a link opens AI Import from text, prefilled (cut to 20,000 characters). It is not sent on its own: random shared text should not spend a Trial Import.
- Both screens say the content was received from another app.
- The import runs for the device's User (a Guest until signed in); the session is created on first launch, as for every API call.

## Consequences

- Only `text/*` is accepted; images and files are not shared to the app.
- Expo Go and web have no native module; the hook does nothing there.
- The native code is not compiled locally. On the first Android EAS build, check: Foodie App is in the share sheet for a link (Chrome) and for plain text (Notes/Keep); sharing a recipe-site link with the app closed and with it in the background opens Import, says it was received and starts Site Import; a YouTube/TikTok/Instagram link starts video AI Import (or the paywall); text without a link opens AI Import prefilled; sharing the same thing twice opens Import twice, not zero times; a normal launch and Recipe Links (`/r/<id>`) still work.
