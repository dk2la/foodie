# Recipe photos go through the API into R2 under immutable keys

The app uploads a Recipe photo to the API (`PUT /recipes/:id/photo`, multipart), not straight to storage. The API decodes it with `sharp`, turns it upright, strips its metadata (a phone photo carries its location), and stores two WebP sizes in Cloudflare R2 through R2's S3-compatible API (`aws4fetch`, no AWS SDK): `small` (480 px longest side) for lists and `large` (1600 px) for the recipe card. Presigned direct uploads were rejected: they would store whatever the phone sent, full size and with metadata, and need a second step to resize.

`recipes.photo_key` holds the key prefix; the objects are `<photo_key>-small.webp` and `<photo_key>-large.webp`. Every upload gets a new random key, so an object never changes and is served with `Cache-Control: immutable`; the app caches it on disk (expo-image) by URL. Replacing a photo deletes the old objects; deleting the photo, its Recipe, or the account (ADR 0017) deletes them too, and so does a Guest switching to an existing User, which discards the Guest's Household (ADR 0021). Both go through one function, `deleteOwnHouseholds` in `apps/api/src/households.ts`, which deletes the objects before the database rows, so a storage failure leaves the data intact and the deletion can be retried.

The API answers 503 to photo uploads when the `R2_*` variables are not set, and Recipes then show no photo. Tests use an in-memory store.

## Consequences

- Public URLs come from `R2_PUBLIC_URL` (the bucket's custom domain or r2.dev URL); changing it changes every photo URL at once, as only the key is stored.
- An upload is held in memory while it is resized; uploads are capped at 15 MB and Cloud Run's memory must allow for it.
- iOS HEIC photos must be converted to JPEG on the device: the prebuilt `sharp` cannot decode HEIC.
