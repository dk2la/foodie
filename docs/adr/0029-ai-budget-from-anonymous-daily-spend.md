# The AI Budget counts a daily spend table with no User in it

The monthly AI Budget (ADR 0008) is a kill switch: before every model call the AI gateway sums the current UTC month's spending, and once it reaches `AI_MONTHLY_BUDGET_USD` every AI request is refused (503 `ai_unavailable`) for everyone until the next month or a higher budget.

The sum cannot come from `ai_requests`: those rows cascade from `users` (ADR 0017), so deleting accounts would lower the month's spending and let real spending pass the budget. Instead every logged model call also adds its cost to `ai_spend_days` (UTC day, task, requests, dollars), in the same transaction as its `ai_requests` row. That table holds no User and no personal data, so it is shared data in `SHARED_TABLES` and survives account deletion. One row per day and task keeps the monthly sum a scan of at most a few hundred rows and still lets the owner see spending per day and task. The migration seeds it from the existing `ai_requests`.

## Considered options

- Sum `ai_requests` and stop cascading it, or null its `user_id` on deletion: keeps per-request rows of deleted Users around and breaks the ADR 0017 rule that user tables cascade.
- One row per month: enough for the switch, but loses the daily view for no real saving.
- OpenRouter's credit limit on the key: a hard stop the owner should still set, but it fails AI with errors instead of a friendly message, and it is not changeable from server config.

## Consequences

- The alert: the request that takes the month's spending to the budget logs an error in the Cloud Run logs and sends a Sentry message (tag `alert: ai-budget`); later refused requests don't repeat it.
- Requests already in flight when the budget is reached still finish, so spending can pass the budget by a few requests.
- Streaming tasks (Nutritionist) call the gateway's `checkLimits` before the model and `logRequest` after it, so they count against the same budget.
