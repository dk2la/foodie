# Account deletion on the website is an email request, handled by hand

Google Play requires a web page where a former user can ask to delete their account without the app. The app itself deletes the account at once (`DELETE /me`, ADR 0017). On the website we only offer a prefilled email to the support address; the owner verifies that the request comes from the email linked to the account and deletes it with the same `deleteAccount` code, within 30 days.

A self-service web flow would need web sign-in (Apple, Google, email) on the static site, or emailed confirmation links, so a new backend surface and an abuse vector for a request that will be rare: most people delete in the app. Guests who never linked a sign-in method cannot be found from the web at all, since their only identifier lives on the phone; the page says so.

## Consequences

- The site stays fully static (`apps/site`, Cloudflare Pages); no API endpoint for the web request.
- Someone must read the support inbox and answer within 30 days. If requests become frequent, build an emailed-confirmation flow on the API.
