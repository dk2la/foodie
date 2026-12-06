# Website: privacy policy, terms, support, account deletion

`apps/site` is a static site on Cloudflare Pages. The app links to it from Profile; the stores need its URLs (privacy policy, support, and Google Play's account deletion URL).

| Page | Path |
| --- | --- |
| Home | `/` |
| Privacy Policy | `/privacy` |
| Terms of Use | `/terms` |
| Support | `/support` |
| Delete your account (web request, ADR 0022) | `/delete-account` |
| Recipe Link without the app (ADR 0033) | `/r/<id>` |

## How it is built

No framework: `src/build.ts` wraps each body in `pages/<slug>.html` in one layout and copies `public/` as is. Run with `pnpm --filter @foodie/site build`; the output is `apps/site/dist`.

- `src/config.ts` holds the app name, operator, contact email and "last updated" date in one place. Pages use them as `{{appName}}` etc.; an unknown placeholder fails the build.
- Pages marked `draft` in `PAGES` show a "Draft" banner. Remove the flag once the owner (or a lawyer) has reviewed the text.
- `public/_headers` sets security headers (Cloudflare Pages format); the build fills in the API origin for the CSP.
- `public/_redirects` serves `r.html` for every `/r/<id>`.
- `src/build.test.ts` checks that no placeholder is left, internal links resolve, the privacy policy covers health data and AI, and the Recipe Link files are right.

Build-time environment (the deploy passes repository variables; all optional, none secret):

| Variable | Used for |
| --- | --- |
| `API_URL` (from `EXPO_PUBLIC_API_URL`) | the Recipe Link page asks `GET /links/catalog/:id` for the title |
| `APPLE_TEAM_ID` | `/.well-known/apple-app-site-association` |
| `ANDROID_CERT_SHA256` (comma-separated) | `/.well-known/assetlinks.json` |

An unset variable leaves its file out (the build warns); a malformed one fails the build.

## Recipe Links (ADR 0033)

"Share link" on a Catalog Recipe's card shares `<site>/r/<id>`. With the app installed, iOS (universal links) and Android (App Links) open it in the app: `apps/mobile/app.config.ts` claims `applinks:<site host>` and an `https://<site host>/r/` intent filter with `autoVerify`, and `app/r/[id].tsx` shows the card. Without the app, the link shows `r.html`: the title (from the API) and store links.

The bundle id and package (`com.dk2la.foodie`) are placeholders until the final name (#78). They are in two places: `apps/mobile/app.config.ts` and `APP` in `src/config.ts` (a test fails if they differ). Changing them later means new association files and a new app build.

## Deploy

`.github/workflows/deploy-site.yml` deploys on every push to `master` that touches `apps/site` (and by hand from the Actions tab) with `cloudflare/wrangler-action`. The first run creates the Pages project `foodie-site`. Without the secrets the job passes and deploys nothing.

## Owner setup

1. Cloudflare account → copy the **Account ID** (Workers & Pages overview, right column).
2. My Profile → API Tokens → Create Token → Custom token with permission **Account → Cloudflare Pages → Edit**, limited to that account.
3. Add the secrets:

   ```sh
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```

4. Run "Deploy site" from the Actions tab (or push to `master`). The site appears at `https://foodie-site.pages.dev` (Cloudflare adds a suffix if that name is taken: check the project page).
5. If the URL differs, or after adding a custom domain (Pages project → Custom domains), set it for app builds: `gh variable set EXPO_PUBLIC_SITE_URL --body https://...`. Without the variable the app uses the default in `apps/mobile/app.config.ts`.
6. Before the store release, in `apps/site/src/config.ts`: the final app name (#78), the operator (name and address of the person or company responsible), and a real support email that someone reads. Fill the `[N]`-day retention placeholders in `pages/privacy.html` and `pages/delete-account.html`, have the legal texts reviewed, then remove the `draft` flags.
7. Recipe Links (after the final bundle id, #78):
   - Apple: [developer.apple.com](https://developer.apple.com/account) → Membership details → **Team ID**. `gh variable set APPLE_TEAM_ID --body ABCDE12345`. EAS turns on the Associated Domains capability for the App ID when it builds with `associatedDomains`.
   - Android: Play Console → the app → Test and release → App integrity → App signing → **SHA-256 certificate fingerprint** of the app signing key (and of the upload key, plus `eas credentials` → Android → the keystore's SHA-256 for builds installed outside Play). `gh variable set ANDROID_CERT_SHA256 --body "AA:BB:…,CC:DD:…"`.
   - The App Store URL: once the app exists in App Store Connect, set `APP.appStoreUrl` in `src/config.ts` to `https://apps.apple.com/app/id<Apple ID>`.
   - Redeploy the site, then check `https://<site>/.well-known/apple-app-site-association` and `…/assetlinks.json` (Google's [Statement List tester](https://developers.google.com/digital-asset-links/tools/generator)). Apple caches the file through its CDN, so a fix can take a while to reach devices.
   - If the site moves to its own domain, set `EXPO_PUBLIC_SITE_URL` before the app build: the app claims the host of that URL.
8. Store consoles: Privacy Policy URL `…/privacy`, Support URL `…/support`, and in Google Play (Data safety → Data deletion) the deletion URL `…/delete-account`.

## Handling a deletion request

Requests arrive by email (ADR 0022). Reply only to the email address linked to the account (or the Apple private relay address); find the User by that email, delete them with the same code as the app (`deleteAccount` in `apps/api/src/account.ts`), confirm by email, all within 30 days.
