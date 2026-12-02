# Site Import fetches pages behind an address check and keeps Import Drafts as JSON

Site Import fetches a page the user links to, so the API makes requests to URLs chosen by users. To keep those requests off our own network (SSRF), the fetcher allows only http(s), connects only to public IP addresses, and checks the address on every connection through the socket's DNS lookup, so a redirect or a DNS answer that changes between check and connect can't reach a private, loopback or link-local address (including the cloud metadata address). Pages are limited to 10 seconds, 3 MB and 5 redirects. The Recipe is read from schema.org markup (JSON-LD, then microdata); ingredient lines are parsed by deterministic code in `@foodie/shared` (no AI, so Site Import stays free) and matched to Products with the same search as manual entry, in the page's language when it is a UI language.

The result is an Import Draft in `import_drafts`: one JSON document per draft, owned by the Household. A draft may not be a valid Recipe yet (no Servings, no Steps) and is only ever read and written whole, so it does not get Recipe rows (ADR 0019). Confirming sends a `recipeInputSchema` body, creates the Personal Recipe with the existing recipe code and deletes the draft; the Source link is always the page the draft came from. Images are not read, so third-party images are never copied.

## Consequences

- AI Import will produce the same Import Draft shape, so review and confirm work the same for both.
- Unconfirmed drafts accumulate until discarded; a cleanup of old drafts may be needed later.
