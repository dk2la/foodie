# AI Import jobs run in the API process for now, behind a queue interface

> Superseded in part by ADR 0052: jobs now run in the import worker through Cloud Tasks, and the API no longer runs with `--no-cpu-throttling`. The job lifecycle, the model answer and the draft described here still hold.

AI Import from pasted text takes a model several seconds to tens of seconds, too long to hold the request, so it is an async job (ADR 0010): `POST /imports/ai/text` stores a row in `import_jobs` (`processing`), hands its id to an `ImportQueue` and answers 202; the job calls the model through the AI gateway, matches the Ingredients to Products with the same search as Site Import, saves an Import Draft and marks the job `ready` (or `failed` with a reason). The app polls the job and opens the draft, which is reviewed and confirmed exactly like a Site Import draft (ADR 0026).

ADR 0010 triggers jobs with Cloud Tasks. Text import needs no separate worker (no `yt-dlp`, no `ffmpeg`), so for now the production queue runs the job in the API process right after the response, and Cloud Run is deployed with `--no-cpu-throttling` so the job keeps its CPU after the response is sent. Tests use an in-memory queue the test drains, so they see the job `processing` first. The route only knows the `ImportQueue` interface (`enqueue(jobId)`), so Cloud Tasks (with the video worker) or pg-boss replace it without touching the import logic.

The model answers with `aiImportAnswerSchema` from `@foodie/shared`: the Recipe in the UI language with metric quantities as amount and unit, Steps pointing at Ingredients by position, or `recipe: null` when the text holds none. Quotas and the AI Budget are checked once when the job is started, so the user is told at once, and again by the gateway when the job runs.

## Considered options

- Cloud Tasks now: needs a queue, a service account and an authenticated internal endpoint set up by the owner, for a job that fits in the API process.
- Answering synchronously: the request could outlive a mobile connection and the issue asks for a job with a status.

## Consequences

- With `--no-cpu-throttling` Cloud Run bills an instance for as long as it is up (it still scales to zero when idle), not only while it serves requests.
- A job lost with its instance (deploy, crash) stays `processing` in the table; it is shown as `failed` once it is 5 minutes old, and the user can start again.
- The pasted text is stored only until the job finishes. A job keeps its draft's id until the draft is confirmed or discarded; jobs cascade from their Household and User (ADR 0017).
- Trial Imports (#63) replace the route's Pro guard with one that also counts Trial Imports (ADR 0049).
