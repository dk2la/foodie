# Backend deploy

Every push to `master` runs `.github/workflows/deploy.yml`, which deploys the whole backend to the AWS project in `eu-north-1` with AWS CDK (`infra/`, ADR 0067):

- **API**: a Lambda function (Node 24, arm64) behind a Function URL with response streaming, so Nutritionist replies still arrive in parts (ADR 0043). CloudFront sits in front of it; until there is a domain, the API's address is the distribution's own `https://<id>.cloudfront.net`.
- **Import worker**: a second Lambda, built from `apps/worker/Dockerfile` (with `yt-dlp` and `ffmpeg`), consuming the SQS import queue (see "Import worker" below).
- Logs go to CloudWatch with a bounded retention; errors go to Sentry as before (`docs/observability.md`).

The workflow:

1. installs and builds;
2. when the `DATABASE_URL` secret is set, runs the migrations and the Products import (`pnpm --filter @foodie/db products:import`) and the Catalog seed (`pnpm --filter @foodie/api catalog:seed`); all three are idempotent;
3. assumes the deploy role through GitHub OIDC (no AWS key is stored anywhere);
4. runs `pnpm --filter @foodie/infra run deploy` (`cdk deploy`) with `GIT_COMMIT` and every runtime setting in its environment; the CDK app sets each non-empty one on the function(s) that need it (`infra/src/env.ts`);
5. prints the API address (`ApiUrl` from `infra/cdk-outputs.json`, also in the run's summary);
6. polls `$ApiUrl/health` until it returns this commit, or fails after about 5 minutes.

So the running API is identified by its git commit: `GET /health` returns it as `commit`. Regular CI (`ci.yml`) never touches AWS.

Pull requests and forks cannot deploy: the workflow has no `pull_request` trigger, and the deploy role trusts only workflows running on `master` of this repository.

## One-time setup (owner)

Do these in order, in one sitting. Commands with `aws` run in **AWS CloudShell** (the `>_` icon in the top bar of the AWS Management Console, with the Region set to Europe (Stockholm) `eu-north-1`): it is already signed in as you, so no access key is needed. Commands with `gh` run on your machine in this repository.

### 1. Confirm the Region

In AWS Settings → View all projects → your project → Overview → Additional info → Region, check that it says `eu-north-1`. Every AWS resource of the app lives there; only CloudFront's global parts are in `us-east-1`.

### 2. Database: a new Neon project in Frankfurt

1. In the Neon console, create a new project with the Region **AWS Europe Central 1 (Frankfurt), `eu-central-1`**, Postgres 17.
2. On its dashboard, Connect → turn on **Connection pooling** → copy the connection string. The pooled host has `-pooler` in its name, for example `postgres://user:password@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`. Lambdas open one connection per instance, so they must go through the pooler.
3. `gh secret set DATABASE_URL` and paste it.

The old Neon project (`us-east-2`) holds no data worth keeping (the app is not launched); delete it once the new one works. While `DATABASE_URL` is empty the deploy still works: `/health` answers and database routes (including sign-in) answer 503.

### 3. CDK bootstrap

In CloudShell:

```sh
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
npx --yes aws-cdk@2 bootstrap "aws://$ACCOUNT/eu-north-1"
```

This creates the `CDKToolkit` stack: an S3 bucket and an ECR repository for deploy assets (the API bundle, the worker image) and the `cdk-*` roles that deployments use. `us-east-1` does not need a bootstrap until a custom domain needs a CloudFront certificate there.

### 4. GitHub OIDC provider and deploy role

In CloudShell (replace the repository if it ever moves; `gh repo view --json nameWithOwner` prints it):

```sh
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REPO=dk2la/foodie
# GitHub signs this repository's tokens with an immutable subject that carries the owner's and
# the repository's ids (`repo:dk2la@61742114/foodie@1479884205:...`). Read the prefix from GitHub:
SUB_PREFIX=$(gh api repos/$REPO/actions/oidc/customization/sub --jq .sub_claim_prefix)

# The identity provider for GitHub Actions tokens (once per AWS account)
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com

# Trust: only workflows on master of this repository
cat > trust.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::$ACCOUNT:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "$SUB_PREFIX:ref:refs/heads/master"
        }
      }
    }
  ]
}
EOF

# Permissions: only assuming the CDK bootstrap roles, which do the actual deploy
cat > permissions.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::$ACCOUNT:role/cdk-*"
    }
  ]
}
EOF

aws iam create-role --role-name github-deploy \
  --assume-role-policy-document file://trust.json \
  --description "GitHub Actions deploy (master of $REPO)"
aws iam put-role-policy --role-name github-deploy \
  --policy-name assume-cdk-roles --policy-document file://permissions.json

aws iam get-role --role-name github-deploy --query Role.Arn --output text
```

The last command prints the role ARN (`arn:aws:iam::<account>:role/github-deploy`). If `create-open-id-connect-provider` says the provider already exists, skip it.

### 5. GitHub secrets

On your machine:

```sh
gh secret set AWS_DEPLOY_ROLE_ARN --body "arn:aws:iam::<account>:role/github-deploy"
gh secret set CLOUDFRONT_ORIGIN_SECRET --body "$(openssl rand -hex 32)"
gh secret set BETTER_AUTH_SECRET --body "$(openssl rand -base64 32)"   # if not set yet
```

`CLOUDFRONT_ORIGIN_SECRET`: CloudFront adds it to every request as the header `x-origin-secret`, and the API answers 403 without it, so nobody can bypass CloudFront by calling the Function URL directly. Rotate it by setting a new value and redeploying.

`BETTER_AUTH_SECRET` is required once `DATABASE_URL` is set. Changing it signs everyone out, and a signed-out Guest loses their data.

The optional secrets stay as they were; each integration is off while its secret is empty:

| Secret | Turns on |
| --- | --- |
| `SENTRY_DSN_API` | Sentry for the API and the worker (as `SENTRY_DSN`), `docs/observability.md` |
| `POSTHOG_KEY`, `POSTHOG_HOST` | PostHog analytics, `docs/observability.md` |
| `APPLE_BUNDLE_ID`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_IOS_CLIENT_ID`, `RESEND_API_KEY`, `EMAIL_FROM` | linking Apple, Google and email, `docs/sign-in.md` |
| `REVENUECAT_WEBHOOK_AUTH`, `REVENUECAT_SECRET_API_KEY` | Pro sync, `docs/pro.md` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` | Recipe photos, `docs/photos.md` |
| `OPENROUTER_API_KEY` | AI features, `docs/ai.md` |
| `EXPO_ACCESS_TOKEN` | push with Expo's enhanced push security (ADR 0057) |
| `TRIAL_IMPORT_HMAC_SECRET` | used Trial Imports kept across account deletion (ADR 0068); any long random string, e.g. `openssl rand -hex 32`, never changed afterwards |

### 6. First deploy, then the API address

Push to `master` (or run the Deploy workflow by hand). The first deploy creates the CloudFront distribution, which can take a few minutes. The run prints the API address in its log and its summary, `https://<id>.cloudfront.net`. Then:

```sh
gh variable set BETTER_AUTH_URL --body "https://<id>.cloudfront.net"
gh variable set EXPO_PUBLIC_API_URL --body "https://<id>.cloudfront.net"
gh workflow run deploy.yml --ref master
```

The redeploy passes `BETTER_AUTH_URL` to the API. `EXPO_PUBLIC_API_URL` is what the mobile builds (`docs/mobile-builds.md`) and the site (`deploy-site.yml`) use. The address stays as long as the distribution does; a custom domain is added to the same distribution later.

### 7. Free plan → Paid plan before 2027-06-03

The AWS project starts on the Free plan (USD 100 credits), which ends on **2027-06-03**; when it ends, the API stops. Before launch, and before that date, upgrade the project to the Paid plan in AWS Settings → Billing, and consider a spend limit there.

## Hand-tuned settings (GitHub variables)

Settings that are tuned by hand live as GitHub Actions **variables** (Settings → Secrets and variables → Actions → Variables, or `gh variable set NAME`), and every deploy passes them to the Lambdas, so a deploy never resets them:

| Variable | Meaning |
| --- | --- |
| `AI_MODELS` | OpenRouter model per AI task, e.g. `recipe-translation=openai/gpt-5-mini,ai-import=...` (`docs/ai.md`) |
| `AI_QUOTAS` | fair-use Quotas per task, e.g. `recipe-translation=10/hour,recipe-translation=30/day` (`docs/ai.md`) |
| `AI_MONTHLY_BUDGET_USD` | the AI Budget in dollars per month, e.g. `250` (`docs/ai.md`) |
| `FREE_FEATURES` | Pro features opened to everyone, e.g. `recipe-translation` (`docs/pro.md`) |
| `BETTER_AUTH_URL` | the API's public address (step 6) |
| `EXPO_PUBLIC_API_URL` | the API address the app and the site are built with (step 6) |

An empty or missing variable means the code default. To change a value: edit the variable, then re-run the Deploy workflow (`gh workflow run deploy.yml --ref master`). An invalid value (an unknown task or feature) stops the API from starting, so the smoke test fails the deploy.

## Secrets in the CloudFormation template

The deploy puts secrets into the Lambdas' environment variables at synth time, so they also appear in the CloudFormation template (kept in the CDK bootstrap S3 bucket) and in the Lambda and CloudFormation consoles. Anyone with read access to the AWS project can see them; nobody else can, and the public repository and workflow logs never hold them. This is accepted while the owner is the only team member: AWS Secrets Manager or SSM Parameter Store would hide them from the template but add cost and code to read them at start-up. Revisit before adding team members to the AWS project.

## Import worker

AI Import jobs (pasted text and video links) go from the API into an SQS queue; the worker Lambda (`apps/worker`, built from `apps/worker/Dockerfile` with `yt-dlp` and `ffmpeg`) consumes it with a 5-minute timeout and a capped concurrency. A job that fails 3 times moves to a dead-letter queue. The API gets the queue's URL from the stack itself; nothing to set up. The worker reads `DATABASE_URL`, `OPENROUTER_API_KEY`, `SENTRY_DSN_API`, `POSTHOG_*` and `EXPO_ACCESS_TOKEN` from the same secrets as the API and sends the AI Import push notifications (ADR 0057).

Locally (`NODE_ENV` not `production`) the API runs jobs in its own process instead; video jobs then fail as `video_unavailable`, because only the worker reads videos.

Logs: CloudWatch → Log groups → the worker function's log group (`/aws/lambda/...`, named after the function in the Lambda console).

### Dead-letter queue (check by hand)

Nothing alerts on it yet. Now and then, or when a User reports a stuck import:

- Console: SQS (Region `eu-north-1`) → the queue whose name contains `DeadLetter` → "Messages available".
- CLI (CloudShell):

  ```sh
  DLQ=$(aws cloudformation describe-stacks --stack-name FoodieStack --region eu-north-1 \
    --query "Stacks[0].Outputs[?OutputKey=='DeadLetterQueueUrl'].OutputValue" --output text)
  aws sqs get-queue-attributes --queue-url "$DLQ" --region eu-north-1 \
    --attribute-names ApproximateNumberOfMessages
  ```

A message there is a job that failed 3 times; the worker's log and Sentry say why. SQS deletes messages after the queue's retention period.

### Old worker images

Each deploy that changes the worker pushes a new image into the CDK bootstrap ECR repository, and CDK never deletes old ones. Once, in CloudShell, add a lifecycle rule that keeps the 10 newest images (the running worker always uses the newest):

```sh
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
aws ecr put-lifecycle-policy --region eu-north-1 \
  --repository-name "cdk-hnb659fds-container-assets-$ACCOUNT-eu-north-1" \
  --lifecycle-policy-text '{"rules":[{"rulePriority":1,"description":"Keep the 10 newest images","selection":{"tagStatus":"any","countType":"imageCountMoreThan","countNumber":10},"action":{"type":"expire"}}]}'
```

If a later `cdk bootstrap` (an upgrade of the CDKToolkit stack) resets the repository's policy, run this again.

## Check a deploy

```sh
curl https://<id>.cloudfront.net/health
# {"status":"ok","commit":"<git sha>"}
```

The workflow does this check itself as its last step.

## Leftovers from Google Cloud

- After the first successful AWS deploy, delete the GitHub secrets `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `GCP_PROJECT_ID`, `GCP_REGION` and `GCP_TASKS_SERVICE_ACCOUNT` (`gh secret delete NAME`), and shut down the Google Cloud project.
- The way back: the branch `archive/gcp` holds the Google Cloud setup (Cloud Run, Cloud Tasks, its workflows and docs) as it was. Going back means merging it, restoring those secrets and deploying.
