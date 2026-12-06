# Pro: RevenueCat setup and server check

Pro is the RevenueCat entitlement `pro` (ADR 0008). The app buys through RevenueCat with our User id as the RevenueCat app user id; RevenueCat calls the API webhook on every subscription event; the API stores the result in the `entitlements` table and checks it on Pro features (ADR 0014).

## How the API uses it

- `POST /webhooks/revenuecat` accepts RevenueCat events. It requires the `Authorization` header to equal `REVENUECAT_WEBHOOK_AUTH`, answers 401 otherwise and 503 while the secret is not set.
- Purchases, renewals, uncancellations, product changes and extensions set access until the event's expiration. A cancellation keeps access to the end of the paid period; a refund (cancellation with reason `CUSTOMER_SUPPORT`) and an expiration end it. Billing issues change nothing: access lasts until the expiration RevenueCat reported (including a grace period, if enabled).
- Retried and out-of-order events are safe: each event sets state, and an event older than the stored one is ignored.
- `GET /me` returns `user.isPro`.
- `POST /me/pro/refresh` reads the caller's `pro` entitlement from the RevenueCat REST API (`REVENUECAT_SECRET_API_KEY`) and stores it, answering `{ isPro }`; 503 while the key is not set. The app calls it after a purchase or restore, so Pro opens at once and follows a restore to a new device (ADR 0020).
- A Pro feature route uses `proGuard(db, config)("<feature>")` after `requireCaller`. Without Pro it answers **403 `{ "error": "pro_required", "feature": "<feature>" }`**; the app shows the paywall on that error.
- Features are listed in `FEATURES` in `apps/api/src/pro.ts`. Every one is Pro only unless listed in the `FREE_FEATURES` environment variable (comma separated), so a feature can be opened or closed without an app release. It is a GitHub variable that every deploy passes to the API (docs/deploy.md, "Hand-tuned settings"):

  ```sh
  gh variable set FREE_FEATURES --body recipe-translation   # open
  gh variable delete FREE_FEATURES                          # close again
  gh workflow run deploy.yml --ref master                   # apply
  ```

   An unknown feature name stops the API from starting, so a typo can't silently open or lock a feature.

## How the app uses it

- On launch, once the Guest session knows the User id, the app configures RevenueCat with that id as the app user id (`startPurchases` in `apps/mobile/src/lib/purchases.ts`). A build without RevenueCat keys has purchases off: the paywall resolves as "unavailable" and nothing crashes.
- `requirePro(feature)` (`apps/mobile/src/lib/pro.ts`) is the one gate for a Pro feature: it resolves `true` at once for a Pro User; otherwise it shows the RevenueCat paywall of the current offering (`default`: monthly and yearly with the trial, as configured in RevenueCat) and resolves `true` after a purchase or restore. Only one paywall shows at a time.

  ```ts
  if (!(await requirePro("recipe-translation"))) return;
  ```

- Calls to Pro routes need nothing extra: the API client shows the paywall on a 403 `pro_required` and repeats the call once after a purchase.
- `useIsPro()` (`apps/mobile/src/lib/use-me.ts`) is `GET /me`'s `isPro`, or the store's answer right after a purchase, before the API knows.
- After a purchase or restore the app calls `POST /me/pro/refresh` and reloads `GET /me`.
- Profile has "Restore purchases": on a new device it moves the store's purchases to the current User.
- The paywall must never appear during onboarding (PRD): onboarding screens don't call `requirePro` or Pro routes.

## One-time setup (owner)

### 1. Store products

Prices are set in the stores and shown through RevenueCat. Yearly is about 40% cheaper than 12 months; only yearly has the 7-day trial.

App Store Connect (app `com.dk2la.foodie`), Subscriptions:

- Subscription group `Foodie Pro`.
- `foodie_pro_monthly`: auto-renewable, 1 month.
- `foodie_pro_yearly`: auto-renewable, 1 year, with an introductory offer "Free trial, 1 week" for new subscribers.
- In App Information, set "App Store Server Notifications" (production and sandbox) to the URL RevenueCat shows under the app's settings, so cancellations and refunds arrive quickly.
- Create an In-App Purchase key (Users and Access → Integrations → In-App Purchase) for RevenueCat.

Google Play Console (app `com.dk2la.foodie`), Monetize → Subscriptions:

- Subscription `foodie_pro` with two base plans: `monthly` (auto-renewing, 1 month) and `yearly` (auto-renewing, 1 year).
- On `yearly`, an offer `yearly-trial`: free trial, 7 days, eligibility "New customer acquisition".
- A service account with access to financial data for RevenueCat, and Real-time developer notifications pointed at the Pub/Sub topic RevenueCat creates.

### 2. RevenueCat project

1. Create the project `Foodie` and add the App Store app and the Play Store app (bundle id / package `com.dk2la.foodie`) with the keys from step 1.
2. Products: import `foodie_pro_monthly`, `foodie_pro_yearly` (App Store) and `foodie_pro:monthly`, `foodie_pro:yearly` (Play Store).
3. Entitlements: create **`pro`** (identifier exactly `pro`) and attach all four products.
4. Offerings: create `default` (mark it Current) with packages **Monthly** (`$rc_monthly`: both monthly products) and **Annual** (`$rc_annual`: both yearly products).
5. Integrations → Webhooks → Add:
   - URL: `https://<id>.cloudfront.net/webhooks/revenuecat`, the API address the Deploy workflow prints (`ApiUrl`, docs/deploy.md step 6).
   - Authorization header value: generate one with `echo "Bearer $(openssl rand -hex 32)"` and paste it exactly.
   - Environment: both production and sandbox (TestFlight and App Review buy in sandbox).
   - Events: all.
6. Use "Send test event": the API answers 200 once the secret below is deployed.
7. Paywalls → create a paywall for the `default` offering. Show both packages, preselect Annual and mention its 7-day free trial (RevenueCat fills in the trial and prices from the stores). Add the app's 10 languages (en, ru, de, es, fr, it, pt, ja, ko, zh) under the paywall's localizations. The app shows whatever is published here, so the design can change without a release.
8. Project settings → General → **Restore behavior**: keep "Transfer to new App User ID" (the default). "Restore purchases" on a new device then moves Pro to that device's User.
9. Project settings → API keys: copy the **Apple** public key (`appl_…`) and the **Google** public key (`goog_…`), and create a **secret** API key (v1, `sk_…`) for the API.

### 3. GitHub Actions secrets

| Secret | Used by | Value |
| --- | --- | --- |
| `REVENUECAT_WEBHOOK_AUTH` | `deploy.yml` → API Lambda | The exact Authorization header value from step 2.5, including `Bearer ` |
| `REVENUECAT_SECRET_API_KEY` | `deploy.yml` → API Lambda | The secret API key from step 2.9 (`sk_…`) |
| `REVENUECAT_APPLE_KEY` | EAS build → `EXPO_PUBLIC_REVENUECAT_APPLE_KEY` | The Apple public key (`appl_…`) |
| `REVENUECAT_GOOGLE_KEY` | EAS build → `EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY` | The Google public key (`goog_…`) |

```sh
gh secret set REVENUECAT_WEBHOOK_AUTH
gh secret set REVENUECAT_SECRET_API_KEY
gh secret set REVENUECAT_APPLE_KEY
gh secret set REVENUECAT_GOOGLE_KEY
```

The next API deploy (push to `master`) passes the first two to the API Lambda; the next EAS build passes the public keys to the app. All are optional: without them deploys and builds pass, with the webhook, the refresh or the paywall off.

### 4. Testing purchases

Purchases need a real store build: a development or preview EAS build (`docs/mobile-builds.md`), not Expo Go. On iOS sign in with a Sandbox tester (App Store Connect → Users and Access → Sandbox) when buying; on Android add the tester under Play Console → License testing and install the build from an internal testing track. Check in this order: Profile shows "No Pro subscription" → a Pro feature shows the paywall with both plans and the trial → buy → the feature opens and Profile shows "Pro is active" → install on a second device, open Profile, "Restore purchases" → "Pro restored".
