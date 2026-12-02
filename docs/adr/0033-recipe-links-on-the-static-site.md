# Recipe Links live on the static site, which asks the API only for the title

A Recipe Link is `<site>/r/<Catalog Recipe id>` on the static site (`apps/site`, Cloudflare Pages). iOS universal links and Android App Links need the domain to serve `apple-app-site-association` and `assetlinks.json`; the site already has a domain, HTTPS and a deploy, so it serves them, and the app claims only `/r/*` on it. Rejected: links on the API's domain (Cloud Run URL, would have to serve HTML and change when the API moves), and a third-party link service such as Branch (another account and SDK for one link type).

The association files are generated at build time from the bundle id / package in `apps/site/src/config.ts` and the owner's Apple Team ID and Android certificate fingerprints (repository variables `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256`). A missing id leaves its file out; a malformed one fails the build, because a wrong file breaks every link without any error.

Without the app, every `/r/*` is rewritten (`_redirects`) to one static page. Its script reads the id from the path and asks the API's only public read, `GET /links/catalog/:id` (no session, CORS `*`), for the title in the browser's language. Only Catalog Recipes are answered; Personal Recipes are never readable without a session. Rejected: a Cloudflare Pages Function rendering the title on the server (would give link previews, but adds a runtime and its configuration to a site that is otherwise plain files), and putting the title into the link (long, and anyone could change it).

## Consequences

- Link previews in messengers show the generic page title, not the recipe's: the title is filled in by the script. A server-rendered page can replace it later without changing links.
- Only Catalog Recipes have links. Sharing a Personal Recipe needs its own decision (it is private data).
- Changing the site's domain changes `EXPO_PUBLIC_SITE_URL`, so links shared before keep pointing at the old domain.
- In the app `/r/[id]` redirects to the catalog card, which sits on top of the tabs (`unstable_settings.anchor`).
