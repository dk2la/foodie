# Our own API on plain Postgres instead of a BaaS

> The hosting parts of this ADR are superseded by ADR 0067 (AWS Lambda, SQS and CloudFront instead of Cloud Run and Cloud Tasks).

The mobile app talks only to our API (Hono on Cloud Run), never directly to the database. Postgres is used as a plain database (Neon free tier to start), and files go to Cloudflare R2. Supabase and Firebase were rejected: they get expensive as you grow, and direct client access to the database (RLS, their Auth, Edge Functions) creates lock-in that would make migrating take weeks. Today, moving to self-hosted Postgres is a `pg_dump` and a `DATABASE_URL` change.

## Consequences

- All data access authorization lives in API code, not in database policies.
- Google Cloud trial credits (€300 / 90 days) are not used for permanent infrastructure: only services with an always-free tier.
