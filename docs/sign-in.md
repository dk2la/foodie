# Sign-in methods (Apple, Google, email)

Every User starts as a Guest. From Profile a Guest links Sign in with Apple (iOS), Google (iOS and Android) or an email address, keeping the same User and Household; on another device the same sign-in brings that User back. How it works: ADR 0021.

Each method is off until its configuration exists, and nothing breaks meanwhile: the API refuses that provider, and the app hides the Google button without its client IDs. Email codes are only logged (outside production) without an email provider key.

## GitHub Actions secrets

| Secret | Used by | What |
| --- | --- | --- |
| `APPLE_BUNDLE_ID` | API | The iOS bundle identifier, e.g. `com.dk2la.foodie` (`ios.bundleIdentifier` in `apps/mobile/app.config.ts`). Apple ID tokens from the app carry it as audience. |
| `GOOGLE_WEB_CLIENT_ID` | API, app build | Google OAuth client of type *Web application*: `….apps.googleusercontent.com`. |
| `GOOGLE_IOS_CLIENT_ID` | API, app build | Google OAuth client of type *iOS*. |
| `RESEND_API_KEY` | API | Resend API key (sending access) for the sign-in code emails. |
| `EMAIL_FROM` | API | Sender, on a domain verified in Resend, e.g. `Foodie <hello@your-domain.com>`. |

`deploy.yml` passes the API ones to the API Lambda on every deploy (`docs/deploy.md`); `eas-build.yml` passes the Google client IDs into the build as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` / `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Client IDs are not secret, but live here with everything else.

## One-time setup (owner)

### Apple

1. Apple Developer → Certificates, Identifiers & Profiles → Identifiers → the app's App ID → enable **Sign in with Apple**. (EAS also turns it on from `ios.usesAppleSignIn` when it manages the credentials.)
2. `gh secret set APPLE_BUNDLE_ID --body com.dk2la.foodie` (the final bundle identifier, see issue #78).

No Services ID, key or client secret is needed: the app signs in natively and the API only checks the ID token. A Services ID becomes necessary only if a web sign-in is added later.

### Google

In Google Cloud Console → APIs & Services (any Google Cloud project; create one just for sign-in if needed):

1. **OAuth consent screen**: app name Foodie, user type External, scopes `email`, `profile`, `openid`; publish it.
2. **Credentials → Create OAuth client ID**, three times:
   - *Web application* (no redirect URIs needed) → `gh secret set GOOGLE_WEB_CLIENT_ID`.
   - *iOS*, bundle ID as above → `gh secret set GOOGLE_IOS_CLIENT_ID`.
   - *Android*, package `com.dk2la.foodie` and the SHA-1 of the EAS upload keystore (`npx eas-cli credentials -p android` shows it). Not used in code, but Google sign-in on Android fails without it. For Play Store builds add a second Android client with the SHA-1 of Play's app signing key.

### Email (Resend)

1. Sign up at resend.com (free plan: 3,000 emails a month), add and verify your sending domain (DNS records).
2. Create an API key with sending access → `gh secret set RESEND_API_KEY`.
3. `gh secret set EMAIL_FROM --body "Foodie <hello@your-domain.com>"`.

## Local development

Without `RESEND_API_KEY` the API prints each code (`Sign-in code for …`) to its console. Apple and Google need a development build with the configuration above; they do not work in Expo Go.
