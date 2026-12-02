# API deploy

Every push to `master` runs `.github/workflows/deploy-api.yml`: it builds `apps/api/Dockerfile`, pushes the image to Artifact Registry and deploys it to the Cloud Run service `foodie-api`. The image is tagged with the git commit, and `GET /health` returns it as `commit`, so the running API is identified by its commit. Regular CI (`ci.yml`) only builds the image and smoke-tests `/health`, without pushing.

GitHub authenticates to Google Cloud through Workload Identity Federation: no service account key exists anywhere.

## Free tier

- Cloud Run: always-free tier (2M requests, 360k GB-seconds, 180k vCPU-seconds a month). The service runs with `--min-instances 0` (no idle cost), `--max-instances 2` (caps a traffic spike) and request-based CPU (`--cpu-throttling`): it is billed only while serving requests. Background work goes to the import worker (below), never to the API process.
- Artifact Registry: 0.5 GB of storage free. A cleanup policy keeps only the latest images.
- Use a Tier 1 region, for example `us-central1`.
- Workload Identity Federation and IAM are free.

Set a billing budget alert (for example $1) so any charge is noticed at once.

## One-time setup (owner)

Run in Cloud Shell or any shell with `gcloud`, logged in as the project owner. Replace the values in the first block.

```sh
PROJECT_ID=foodie-xxxxx          # your project ID
REGION=us-central1
GITHUB_REPO=dk2la/foodie

gcloud config set project "$PROJECT_ID"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')

# 1. APIs
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com

# 2. Image repository, keeping the 5 latest images
gcloud artifacts repositories create foodie \
  --repository-format docker --location "$REGION"
cat > /tmp/cleanup.json <<'EOF'
[
  {"name": "keep-latest", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 5}},
  {"name": "delete-rest", "action": {"type": "Delete"}, "condition": {"tagState": "any"}}
]
EOF
gcloud artifacts repositories set-cleanup-policies foodie \
  --location "$REGION" --policy /tmp/cleanup.json --no-dry-run

# 3. Deployer service account
gcloud iam service-accounts create github-deployer --display-name "GitHub Actions deployer"
SA="github-deployer@$PROJECT_ID.iam.gserviceaccount.com"
for ROLE in roles/run.admin roles/artifactregistry.writer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$SA" --role "$ROLE"
done
# Lets the deployer run the service as the default compute service account
gcloud iam service-accounts add-iam-policy-binding \
  "$PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --member "serviceAccount:$SA" --role roles/iam.serviceAccountUser

# 4. Workload Identity Federation, trusted only for this repository
gcloud iam workload-identity-pools create github --location global --display-name "GitHub"
gcloud iam workload-identity-pools providers create-oidc github \
  --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition "assertion.repository == '$GITHUB_REPO' && assertion.ref == 'refs/heads/master'"
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$GITHUB_REPO"

# 5. Values for the GitHub secrets
echo "GCP_WORKLOAD_IDENTITY_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github"
echo "GCP_SERVICE_ACCOUNT=$SA"
echo "GCP_PROJECT_ID=$PROJECT_ID"
echo "GCP_REGION=$REGION"
```

The attribute condition means only workflows running on `master` of this repository can get a token: pull requests and forks cannot deploy.

## GitHub Actions secrets

Add them under Settings → Secrets and variables → Actions → Repository secrets (or `gh secret set NAME`):

| Secret | Example |
| --- | --- |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/123456789/locations/global/workloadIdentityPools/github/providers/github` |
| `GCP_SERVICE_ACCOUNT` | `github-deployer@foodie-xxxxx.iam.gserviceaccount.com` |
| `GCP_PROJECT_ID` | `foodie-xxxxx` |
| `GCP_REGION` | `us-central1` |
| `DATABASE_URL` | `postgres://user:password@ep-xxx.us-east-2.aws.neon.tech/foodie?sslmode=require` |
| `BETTER_AUTH_SECRET` | 32+ random characters: `openssl rand -base64 32`. Required once `DATABASE_URL` is set. Changing it signs everyone out, and a signed-out Guest loses their data |

## Database

The API reads Postgres (Neon or any Postgres 16+) from `DATABASE_URL`. While the secret is missing the deploy still works: `/health` answers and database routes (including sign-in) answer 503.

When `DATABASE_URL` is set, every deploy first runs `pnpm --filter @foodie/db products:import`, which applies the drizzle-kit migrations in `packages/db/drizzle` and upserts the curated USDA Products from `packages/db/seed/usda-products.json`. Both steps are idempotent. The deploy then passes `DATABASE_URL` and `BETTER_AUTH_SECRET` to Cloud Run as environment variables.

The same command works locally against any database: `DATABASE_URL=... pnpm --filter @foodie/db products:import`. To refresh the seed from a newer USDA FoodData Central release, update the dataset URLs in `packages/db/src/cli/curate-usda.ts` and run `pnpm --filter @foodie/db usda:curate`.

Optional: `SENTRY_DSN_API`, `POSTHOG_KEY`, `POSTHOG_HOST` turn on error reporting and analytics in the deployed API (see `docs/observability.md`). `REVENUECAT_WEBHOOK_AUTH` turns on the RevenueCat webhook that keeps Pro in sync (see `docs/pro.md`). `APPLE_BUNDLE_ID`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_IOS_CLIENT_ID`, `RESEND_API_KEY`, `EMAIL_FROM` turn on linking Apple, Google and email (see `docs/sign-in.md`). `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` turn on Recipe photos (see `docs/photos.md`).

## Import worker

AI Import jobs (pasted text and video links) run in a second, private Cloud Run service, `foodie-worker` (`apps/worker`, ADR 0052). The API puts each job into the Cloud Tasks queue `import-jobs`; Cloud Tasks POSTs it to the worker with an OIDC token signed as the `import-tasks` service account, and Cloud Run lets only that account in. Every push to `master` runs `.github/workflows/deploy-worker.yml`, which builds `apps/worker/Dockerfile` (with `yt-dlp` and `ffmpeg`) and deploys it; regular CI only builds the image and checks the tools and `/health`.

Until the setup below is done, the worker deploy is skipped and AI Import answers 503. Both services stay on request-based CPU (always-free tier); Cloud Tasks' first million operations a month are free.

One-time setup (owner), in the same shell as above:

```sh
PROJECT_ID=foodie-xxxxx
REGION=us-central1               # the same region as GCP_REGION
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')

# 1. Cloud Tasks and the queue (3 tries per job, at most 4 jobs at a time)
gcloud services enable cloudtasks.googleapis.com
gcloud tasks queues create import-jobs --location "$REGION" \
  --max-attempts 3 --min-backoff 10s --max-concurrent-dispatches 4

# 2. The account Cloud Tasks signs its requests to the worker as
gcloud iam service-accounts create import-tasks --display-name "Cloud Tasks to the import worker"
TASKS_SA="import-tasks@$PROJECT_ID.iam.gserviceaccount.com"

# 3. The API (running as the default compute service account) may create tasks signed as it
API_SA="$PROJECT_NUMBER-compute@developer.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:$API_SA" --role roles/cloudtasks.enqueuer
gcloud iam service-accounts add-iam-policy-binding "$TASKS_SA" \
  --member "serviceAccount:$API_SA" --role roles/iam.serviceAccountUser

echo "GCP_TASKS_SERVICE_ACCOUNT=$TASKS_SA"
```

Then add the GitHub secret `GCP_TASKS_SERVICE_ACCOUNT` with the printed value. On the next push to `master`, the worker deploy creates `foodie-worker`, grants `import-tasks` the `roles/run.invoker` role on it, and the API deploy passes `IMPORT_TASKS_QUEUE`, `IMPORT_WORKER_URL` and `IMPORT_TASKS_SERVICE_ACCOUNT` to the API. The worker reads `DATABASE_URL`, `OPENROUTER_API_KEY` and `SENTRY_DSN_API` from the same secrets as the API. The worker also sends the AI Import push notifications through the Expo Push Service (ADR 0056); the optional secret `EXPO_ACCESS_TOKEN` is needed only with Expo's enhanced push security (docs/mobile-builds.md). The two deploys run side by side; the API uses the worker's deterministic URL (`https://foodie-worker-<project number>.<region>.run.app`) until the worker exists.

Locally (`NODE_ENV` not `production`) the API runs jobs in its own process instead; video jobs then fail as `video_unavailable`, because only the worker reads videos.

Check the worker: `gcloud run services logs read foodie-worker --region "$REGION"`; failed deliveries show in the Cloud Tasks queue in the console.

## Check a deploy

```sh
curl "$(gcloud run services describe foodie-api --region us-central1 --format 'value(status.url)')/health"
# {"status":"ok","commit":"<git sha>"}
```

The workflow does this check itself as its last step.
