# Pro: RevenueCat setup and server check

Pro is the RevenueCat entitlement `pro` (ADR 0008). The app buys through RevenueCat with our User id as the RevenueCat app user id; RevenueCat calls the API webhook on every subscription event; the API stores the result in the `entitlements` table and checks it on Pro features (ADR 0014).

## How the API uses it

- `POST /webhooks/revenuecat` accepts RevenueCat events. It requires the `Authorization` header to equal `REVENUECAT_WEBHOOK_AUTH`, answers 401 otherwise and 503 while the secret is not set.
- Purchases, renewals, uncancellations, product changes and extensions set access until the event's expiration. A cancellation keeps access to the end of the paid period; a refund (cancellation with reason `CUSTOMER_SUPPORT`) and an expiration end it. Billing issues change nothing: access lasts until the expiration RevenueCat reported (including a grace period, if enabled).
- Retried and out-of-order events are safe: each event sets state, and an event older than the stored one is ignored.
- `GET /me` returns `user.isPro`.
- A Pro feature route uses `proGuard(db, config)("<feature>")` after `requireCaller`. Without Pro it answers **403 `{ "error": "pro_required", "feature": "<feature>" }`**; the app shows the paywall on that error.
- Features are listed in `FEATURES` in `apps/api/src/pro.ts`. Every one is Pro only unless listed in the `FREE_FEATURES` environment variable (comma separated), so a feature can be opened or closed without an app release:

  ```sh
  gcloud run services update foodie-api --region us-central1 --update-env-vars FREE_FEATURES=recipe-translation
  gcloud run services update foodie-api --region us-central1 --remove-env-vars FREE_FEATURES
  ```

  Deploys keep this value. An unknown feature name stops the API from starting, so a typo can't silently open or lock a feature.

## One-time setup (owner)

### 1. Store products

Prices are set in the stores and shown through RevenueCat. Yearly is about 40% cheaper than 12 months; only yearly has the 7-day trial.

App Store Connect (app `com.foodie.app`), Subscriptions:

- Subscription group `Foodie Pro`.
- `foodie_pro_monthly`: auto-renewable, 1 month.
- `foodie_pro_yearly`: auto-renewable, 1 year, with an introductory offer "Free trial, 1 week" for new subscribers.
- In App Information, set "App Store Server Notifications" (production and sandbox) to the URL RevenueCat shows under the app's settings, so cancellations and refunds arrive quickly.
- Create an In-App Purchase key (Users and Access → Integrations → In-App Purchase) for RevenueCat.

Google Play Console (app `com.foodie.app`), Monetize → Subscriptions:

- Subscription `foodie_pro` with two base plans: `monthly` (auto-renewing, 1 month) and `yearly` (auto-renewing, 1 year).
- On `yearly`, an offer `yearly-trial`: free trial, 7 days, eligibility "New customer acquisition".
- A service account with access to financial data for RevenueCat, and Real-time developer notifications pointed at the Pub/Sub topic RevenueCat creates.

### 2. RevenueCat project

1. Create the project `Foodie` and add the App Store app and the Play Store app (bundle id / package `com.foodie.app`) with the keys from step 1.
2. Products: import `foodie_pro_monthly`, `foodie_pro_yearly` (App Store) and `foodie_pro:monthly`, `foodie_pro:yearly` (Play Store).
3. Entitlements: create **`pro`** (identifier exactly `pro`) and attach all four products.
4. Offerings: create `default` (mark it Current) with packages **Monthly** (`$rc_monthly`: both monthly products) and **Annual** (`$rc_annual`: both yearly products).
5. Integrations → Webhooks → Add:
   - URL: `https://<cloud-run-url>/webhooks/revenuecat` (the URL `gcloud run services describe foodie-api --format 'value(status.url)'` prints).
   - Authorization header value: generate one with `echo "Bearer $(openssl rand -hex 32)"` and paste it exactly.
   - Environment: both production and sandbox (TestFlight and App Review buy in sandbox).
   - Events: all.
6. Use "Send test event": the API answers 200 once the secret below is deployed.

### 3. GitHub Actions secret

| Secret | Value |
| --- | --- |
| `REVENUECAT_WEBHOOK_AUTH` | The exact Authorization header value from step 2.5, including `Bearer ` |

The next deploy passes it to Cloud Run. The app's RevenueCat public SDK keys (for the paywall) are set up with the paywall, not here.
