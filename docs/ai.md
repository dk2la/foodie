# AI features: gateway, models and costs

All AI goes through the AI gateway in `apps/api/src/ai.ts` (ADR 0025): Vercel AI SDK + OpenRouter, a model per task, Quotas checked before the model is called, and a row in `ai_requests` for every model call.

## Features

- **Recipe translation** (Pro, feature `recipe-translation`): `POST /recipes/:id/translation` with `{ "language": "ru" }` saves the translated Recipe as a new Personal Recipe and answers 201 with it. Quantities, units, Products and Step Timers are copied, never sent to the model. 403 `pro_required` without Pro, 404 for a Recipe of another Household, 429 `quota_exceeded` (with `retryAfterSeconds` and a `Retry-After` header) over a Quota, 502 `translation failed` when the model fails, 503 without `OPENROUTER_API_KEY`.

## Server config (owner)

1. Create an API key at https://openrouter.ai/settings/keys (set a credit limit on it) and add it as the GitHub Actions secret `OPENROUTER_API_KEY`. The next deploy passes it to Cloud Run; without it AI routes answer 503.
2. Models per task default to `DEFAULT_MODELS` in `apps/api/src/ai.ts`. To change one without a release:

   ```sh
   gcloud run services update foodie-api --region us-central1 \
     --update-env-vars AI_MODELS=recipe-translation=openai/gpt-5-mini
   ```

   Several tasks are comma separated; gcloud then needs another delimiter: `--update-env-vars "^@@^AI_MODELS=task-a=model/x,task-b=model/y"`. Deploys keep this value. An unknown task stops the API from starting.
3. Quotas: hidden fair-use limits per User and task, each over a rolling hour or day, default to `DEFAULT_QUOTAS` (`recipe-translation`: 30 a day). `AI_QUOTAS` replaces the Quotas of the tasks it names, the same way as `AI_MODELS`:

   ```sh
   gcloud run services update foodie-api --region us-central1 \
     --update-env-vars "^@@^AI_QUOTAS=recipe-translation=10/hour,recipe-translation=30/day"
   ```

   A request over a Quota is refused before the model is called (429 `quota_exceeded`) and costs nothing; the app says "try again later". Quotas count the User's rows in `ai_requests` (calls that reached the model). Parallel requests can overshoot a Quota by a few.

## Cost log

`ai_requests`: `user_id`, `task`, `model`, `input_tokens`, `output_tokens`, `cost_usd`, `created_at`. AI cost per User for the last 30 days:

```sql
select user_id, sum(cost_usd) as usd, count(*) as requests
from ai_requests where created_at > now() - interval '30 days'
group by user_id order by usd desc;
```

## Adding an AI task

Add the task to `AI_TASKS`, `DEFAULT_MODELS` and `DEFAULT_QUOTAS`, call `ai.generateObject({ userId, task, schema, system, prompt })` from the route, gate the route with `proGuard(...)("<feature>")`, answer `AiQuotaError` with 429 `quota_exceeded`, and test it with the mock models from `createTestApi().ai`. A task that does not fit `generateObject` (streaming) calls `ai.checkLimits({ userId, task })` before the model and `ai.logRequest(...)` after it.
