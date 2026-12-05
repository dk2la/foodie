# AI Import jobs run in the import worker, delivered by Cloud Tasks

> The hosting parts of this ADR are superseded by ADR 0067 (AWS Lambda, SQS and CloudFront instead of Cloud Run and Cloud Tasks).

Supersedes the in-process queue of ADR 0045 and carries out ADR 0010.

Every AI Import job, from pasted text or from a video link, runs in the import worker: `apps/worker`, a private Cloud Run service (`foodie-worker`) whose image holds `yt-dlp` and `ffmpeg`. Starting an import stores the job in `import_jobs` as before and hands its id to the `ImportQueue`; in production that is `cloudTasksQueue`, which creates a Cloud Task in the `import-jobs` queue. Cloud Tasks POSTs `/jobs/<id>` to the worker with an OIDC token signed as the `import-tasks` service account; Cloud Run checks it before the request reaches the worker (the service is deployed with `--no-allow-unauthenticated`, and only that account has `roles/run.invoker`). The API creates tasks as its Cloud Run service account, with an access token from the metadata server: no key, no secret.

The worker runs the same `importJobRunner` as the API code (`@foodie/api/worker`), within the request, so Cloud Run gives it CPU and both services keep request-based billing in the always-free tier (ADR 0001). `--no-cpu-throttling` is gone from the API. A job that fails as an import (no recipe, video unreadable, Quota) is marked `failed` and answered 204; only an unexpected error (e.g. the database) answers 500, and Cloud Tasks retries. A repeated delivery does nothing because the runner only takes `processing` jobs, and a run that comes after the 5-minute timeout marks the job failed instead of running it.

A video job reads the link with `yt-dlp`: metadata (`--dump-single-json`), then one subtitle track as WebVTT — uploaded subtitles in the spoken language, else the automatic captions of the original speech, never a machine translation. The title, channel, description and subtitles go to the model as text, through the same pipeline and prompt rules as pasted text. The video's canonical link and channel become the Recipe's Source; the video, its audio and its thumbnail are never downloaded. A video with neither description nor subtitles fails with `no_recipe` for now; #66 transcribes its audio there. Only YouTube, TikTok and Instagram links are accepted (`videoPlatformOf` in `@foodie/shared`), so the worker never fetches an arbitrary URL.

The in-process queue stays for local development (`NODE_ENV` not `production`); tests use the memory queue. In production without the Cloud Tasks settings, AI Import answers 503.

## Considered options

- An authenticated endpoint on the API instead of a worker: the API image would need `yt-dlp` and `ffmpeg`, and video jobs would compete with app requests for the API's two instances.
- pg-boss: needs a process that polls, i.e. an always-on instance. It stays the drop-in for a self-hosted server behind `ImportQueue`.
- Checking the OIDC token in the worker's code: Cloud Run's IAM check does it before any code runs, with nothing to configure in the app.

## Consequences

- The owner sets up a Cloud Tasks queue and a service account once (docs/deploy.md, "Import worker"). Cloud Tasks' first million operations a month are free.
- The worker deploys on every push to `master` (`deploy-worker.yml`); CI builds its image without pushing and checks `yt-dlp` and `ffmpeg` in it. The image takes the latest `yt-dlp` release at build time, because platforms change often.
- Instagram and TikTok block server IPs from time to time (ADR 0010): such a job fails with `video_unavailable`, and the app offers pasting the text.
- The app lists running and failed imports on the Recipes tab (`GET /imports/ai/jobs`, kept 7 days); a failed one can be dismissed.
