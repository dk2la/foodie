# One AI gateway for every model call, with a cost log

Every request to a language model goes through one API module, `apps/api/src/ai.ts`: `generateObject({ userId, task, schema, system, prompt })`. It uses the Vercel AI SDK with the OpenRouter provider, asks for structured output validated by a Zod schema, takes the model for the task from server config, and writes one row per request to `ai_requests` (User, task, model, input and output tokens, cost in dollars as OpenRouter reports it). Features never import the AI SDK or OpenRouter themselves.

Server config is environment variables on Cloud Run, so it changes without a release (like `FREE_FEATURES`, ADR 0008): `OPENROUTER_API_KEY` (without it AI routes answer 503) and `AI_MODELS`, a comma-separated `task=model` list that overrides the defaults in `DEFAULT_MODELS`. An unknown task name stops the API from starting.

Tests never call the network: the gateway takes `languageModel(modelId)`, which is OpenRouter in production and the AI SDK's `MockLanguageModelV4` in tests (`apps/api/src/test/mock-ai.ts`).

## Consequences

- Quotas (#58) and the AI Budget (#59) are checks in the gateway before the model is called, reading `ai_requests` (indexed by User, task and time, and by time).
- A paid answer that fails validation is still logged; a call that never reached the model is not.
- `ai_requests` cascades from `users` (ADR 0017), so deleting an account removes its cost rows and lowers that month's logged spending.
- A translation is saved as a new Personal Recipe; the model sees only the Recipe's words, and quantities, units, Products and Step Timers are copied from the original.
