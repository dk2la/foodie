# Recipe photos: Cloudflare R2 setup

Recipe photos are uploaded to the API, resized with `sharp` and stored in a Cloudflare R2 bucket (ADR 0030). Until the secrets below exist, photo uploads answer 503 and everything else works.

## How the API uses it

- `PUT /recipes/:id/photo` (multipart field `photo`, up to 15 MB, JPEG/PNG/WebP/AVIF/GIF/TIFF) stores a `small` (480 px) and a `large` (1600 px) WebP and returns the Recipe with `photo: { small, large }` URLs. It replaces and deletes any previous photo.
- `DELETE /recipes/:id/photo` removes the photo and its files.
- Deleting a Recipe or the account (`DELETE /me`) deletes its photo files.
- Objects are named `recipes/<recipe id>/<random>-small.webp` / `-large.webp` and never change, so they are served with `Cache-Control: public, max-age=31536000, immutable`.

## One-time setup (owner)

1. Cloudflare dashboard → R2 → **Create bucket**, e.g. `foodie-photos` (location: automatic). Note your **Account ID** (shown on the R2 overview page).
2. Make the bucket readable from the internet, one of:
   - **Custom domain** (recommended for production): bucket → Settings → Public access → Custom Domains → Connect Domain, e.g. `photos.example.com` (the domain must be on Cloudflare). Public URL: `https://photos.example.com`.
   - **r2.dev subdomain** (fine to start; rate-limited, not for heavy traffic): bucket → Settings → Public access → R2.dev subdomain → Allow. Public URL: the shown `https://pub-xxxx.r2.dev`.
3. R2 → **Manage R2 API Tokens** → Create API token: permission **Object Read & Write**, applied to the `foodie-photos` bucket only, no expiry (or a reminder to rotate). Copy the **Access Key ID** and **Secret Access Key** (shown once).
4. Add the GitHub Actions secrets (Settings → Secrets and variables → Actions, or `gh secret set NAME`):

| Secret | Example |
| --- | --- |
| `R2_ACCOUNT_ID` | `0123456789abcdef0123456789abcdef` |
| `R2_ACCESS_KEY_ID` | from step 3 |
| `R2_SECRET_ACCESS_KEY` | from step 3 |
| `R2_BUCKET` | `foodie-photos` |
| `R2_PUBLIC_URL` | `https://photos.example.com` or `https://pub-xxxx.r2.dev` |

The next deploy to `master` passes them to the API Lambda (`.github/workflows/deploy.yml`, `docs/deploy.md`). Photos turn on only when all five are set.

## Check

After a deploy, add a photo to a recipe in the app; it should appear on the card and in the list. In the bucket you should see two `.webp` objects under `recipes/<id>/`. Deleting the photo or the recipe removes them.

Catalog Recipes get their photos from the `catalog:photos` script instead of uploads: see `docs/catalog-photos.md`.
