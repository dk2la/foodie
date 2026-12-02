# Remote push notifications go through the Expo Push Service

When an AI Import job becomes ready or fails, the User gets a push notification. It is the app's first remote push; Step Timer notifications stay local (ADR 0032).

The app gets the device's Expo push token (`getExpoPushTokenAsync` with the EAS project id) and registers it with `PUT /push-tokens`; the API keeps it in `push_tokens`, one row per token, owned by the User (`ON DELETE CASCADE`, ADR 0017). Registering a token again moves it to the current User, since a token is one device. The app registers at launch and when the User changes, if permission is granted; without permission it removes the token it registered before (`DELETE /push-tokens`). A token the Expo Push Service reports as `DeviceNotRegistered` is deleted when a push to it is answered so.

Server code pushes with `notify(userId, message)` (`apps/api/src/push.ts`): it sends the message to all of the User's tokens through the Expo Push Service, which forwards to APNs and FCM. A message carries a title, a body, the app route to open (`data.url`) and the Android channel. `notify` never throws: a push is best effort, so a failed push never fails or retries what triggered it. The import job runner calls it once a job's status changes from `processing`, so a repeated Cloud Tasks delivery pushes nothing; the worker sends AI Import pushes (ADR 0052). The text is written by the API in the job's language, the User's UI language when the import started (10 languages). A ready job opens its Import Draft (`/imports/drafts/<id>`), a failed one opens Recipes, which lists it with the reason. The app follows only routes it knows.

Notification permission is asked in context, the first time the user starts an AI Import, after a short explanation, never at launch (same pattern as ADR 0032). Declining only means no push; the import still shows on the Recipes tab.

## Considered options

- Sending to APNs and FCM directly: two protocols, two sets of credentials on the server, and token handling per platform. Expo Push is free, needs no credentials on the server, and EAS holds the APNs key and FCM service account.
- A push queue or the receipts API: tickets already report `DeviceNotRegistered` for most removed apps; receipts would need a second, delayed call. Can be added in `pushNotifier` without changing callers.

## Consequences

- The owner sets up once: the EAS project id, an APNs key on EAS, a Firebase project with its `google-services.json` (GitHub secret `GOOGLE_SERVICES_JSON`, passed to EAS by the build workflow) and its FCM V1 service account key on EAS (docs/mobile-builds.md). Optional: `EXPO_ACCESS_TOKEN` with Expo's enhanced push security.
- Scheduled notifications (#75) reuse `notify`.
- A device shared by two Users gets pushes only for the one who registered it last.
