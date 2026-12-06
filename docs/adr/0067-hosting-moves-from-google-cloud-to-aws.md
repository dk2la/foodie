# Hosting moves from Google Cloud to AWS Lambda and SQS

Status: accepted (2026-12-05). Supersedes the hosting parts of ADR 0001, ADR 0010 and ADR 0052.

The app is not launched yet, so the move needs no zero-downtime cutover and no data migration. Everything outside Google Cloud stays: Postgres on Neon, files on R2, AI through OpenRouter, push through Expo, email through Resend, the site on Cloudflare Pages.

## Plan

1. **GCP archive**: the current `develop` is kept untouched as branch `archive/gcp`. Going back to GCP means merging it back and deploying.
2. **API**: AWS Lambda (Node 24, arm64) behind a Function URL with response streaming, so the Nutritionist's NDJSON replies still arrive in parts (ADR 0043). Hono is wrapped with `streamHandle` from `hono/aws-lambda`; routes do not change. CloudFront sits in front; until there is a domain, the API's address is the distribution's own `*.cloudfront.net` name, which stays as long as the distribution does. A custom domain is added to the same distribution later.
3. **AI Import**: Cloud Tasks is replaced by SQS behind the `ImportQueue` seam. A second Lambda, built from a container image with `yt-dlp` and `ffmpeg`, consumes the queue: 5-minute timeout, visibility timeout above it, 3 attempts, then a dead-letter queue. The worker's HTTP hop and Cloud Run OIDC auth go away.

   Note (#182): each run claims its job with one conditional update that counts `attempts` and sets `startedAt`, only while the job is `processing`, has attempts left and a whole run still ends inside the retry window. A model error with attempts left throws, so SQS delivers the job again; the last attempt fails it. A job is lost (shown as failed, Trial Import given back, never run) when it used all `IMPORT_JOB_ATTEMPTS` and the last run started more than `IMPORT_RUN_TIMEOUT_SECONDS` ago, or when it is older than `IMPORT_RETRY_WINDOW_SECONDS` (every delivery × the visibility timeout, plus a backlog margin for the worker's concurrency of 2). These constants live in `@foodie/shared` and the infra builds the worker timeout, visibility timeout and redrive from them.
4. **Database**: a new Neon project in `eu-central-1` (Frankfurt), close to the AWS Region `eu-north-1`; the old one is in `us-east-2`, ~100 ms per query away. Lambdas connect through Neon's pooler with a pool of `max: 1` per instance. The owner creates the project and puts its URL in the `DATABASE_URL` GitHub secret; the deploy runs migrations and the seed as today.
5. **Infrastructure**: AWS CDK in TypeScript under `infra/`. GitHub Actions deploys on every push to `master`, assuming an AWS role through GitHub OIDC (no stored keys). Secrets stay GitHub Actions secrets and reach the Lambdas' environment through the deploy workflow. CDK bootstrap and the OIDC role are created once from the CLI. Logs go to CloudWatch; errors to Sentry as today.
6. **On `develop`**: the GCP workflows, the Cloud Tasks code and the GCP setup docs are removed; `docs/deploy.md`, `docs/ai.md`, `docs/ROADMAP.md` and `CLAUDE.md` describe AWS.
7. **Before launch**: the AWS project moves from the Free plan (USD 100 credits, ends 2027-06-03) to the Paid plan, or the API stops when the plan ends.

All AWS resources live in the project's Region, `eu-north-1`; only CloudFront's global parts (and its certificate, once there is a domain) are in `us-east-1`.

## Considered options

- API Gateway HTTP API in front of Lambda: does not stream responses, so Nutritionist replies would arrive in one piece.
- Keeping Neon in `us-east-2`: every query would cross the Atlantic.
- Deleting the GCP setup outright: no quick way back if AWS works badly.

## Consequences

- Comments and ADRs that assume Cloud Run's CPU throttling (awaited Sentry flush and PostHog events) still hold on Lambda, which freezes after the response.
- `FREE_FEATURES` and `AI_MODELS`, edited by hand on Cloud Run today, become Lambda environment settings.
