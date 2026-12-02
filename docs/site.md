# Website: privacy policy, terms, support, account deletion

`apps/site` is a static site on Cloudflare Pages. The app links to it from Profile; the stores need its URLs (privacy policy, support, and Google Play's account deletion URL).

| Page | Path |
| --- | --- |
| Home | `/` |
| Privacy Policy | `/privacy` |
| Terms of Use | `/terms` |
| Support | `/support` |
| Delete your account (web request, ADR 0020) | `/delete-account` |

## How it is built

No framework: `src/build.ts` wraps each body in `pages/<slug>.html` in one layout and copies `public/` as is. Run with `pnpm --filter @foodie/site build`; the output is `apps/site/dist`.

- `src/config.ts` holds the app name, operator, contact email and "last updated" date in one place. Pages use them as `{{appName}}` etc.; an unknown placeholder fails the build.
- Pages marked `draft` in `PAGES` show a "Draft" banner. Remove the flag once the owner (or a lawyer) has reviewed the text.
- `public/_headers` sets security headers (Cloudflare Pages format).
- `public/.well-known/` is served as `/.well-known/`. Universal links / App Links files (`apple-app-site-association`, `assetlinks.json`, #52) go there.
- `src/build.test.ts` checks that no placeholder is left, internal links resolve, and the privacy policy covers health data and AI.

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
7. Store consoles: Privacy Policy URL `…/privacy`, Support URL `…/support`, and in Google Play (Data safety → Data deletion) the deletion URL `…/delete-account`.

## Handling a deletion request

Requests arrive by email (ADR 0020). Reply only to the email address linked to the account (or the Apple private relay address); find the User by that email, delete them with the same code as the app (`deleteAccount` in `apps/api/src/account.ts`), confirm by email, all within 30 days.
