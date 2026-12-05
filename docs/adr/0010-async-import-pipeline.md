# AI Import is an async pipeline in a separate worker

> The hosting parts of this ADR are superseded by ADR 0067 (AWS Lambda, SQS and CloudFront instead of Cloud Run and Cloud Tasks).

AI Import from video runs as a separate service (`yt-dlp` + `ffmpeg`) on Cloud Run: job status is stored in Postgres, and jobs are triggered via Cloud Tasks. The description and subtitles are tried first (cheap); audio goes to a multimodal model only if there is no text. The queue is hidden behind an interface so that on a self-hosted server Cloud Tasks can be swapped for pg-boss without changing the logic.

## Consequences

- Instagram and TikTok block downloads from server IPs, so importing from them will break periodically. A "paste the text" fallback is always available, and the success rate is tracked per source.
