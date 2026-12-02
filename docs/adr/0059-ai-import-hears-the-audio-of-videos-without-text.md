# AI Import hears the audio of videos without text

Carries out the audio path of ADR 0010 on top of the worker of ADR 0052.

A video job reads the description and subtitles first, as before. Only when it has neither does the worker download the video's audio and send it to a multimodal model, as task `ai-import-audio` with its own model (`DEFAULT_MODELS`, `google/gemini-2.5-flash`, overridable with `AI_MODELS`) and Quota (10 a day). The request goes through the AI gateway like any other: the AI Budget and the Quota are checked before the download, and the call's tokens and cost are logged in `ai_requests`. The model gets the title and channel as text and the audio as a file part; its structured answer goes down the same Import Draft path as text.

Download: `yt-dlp --format bestaudio/worst --max-filesize 50M`: an audio-only stream, or, where the platform offers none (often TikTok and Instagram), the smallest file with sound. `ffmpeg` drops any picture and makes 16 kHz mono mp3 at 32 kbit/s, cut to 15 minutes: speech stays clear, 15 minutes are under 4 MB, and OpenRouter takes mp3 for every audio model. Both files live in a temporary directory that is removed before the job goes on; nothing is stored.

Limits protect cost: a video the platform says is over 15 minutes fails with `video_too_long` before anything is downloaded, and so does a download over 50 MB. A video of unknown length is cut to 15 minutes. A video without sound fails with `video_unavailable`.

## Considered options

- A speech-to-text model (e.g. Whisper) and then the text model: two calls and two providers instead of one, and the multimodal model also hears amounts said over music.
- Sending the video itself: far more tokens per second, and the picture adds little to a spoken recipe.
- Opus instead of mp3: smaller, but not every audio model on OpenRouter accepts it.

## Consequences

- The worker image is unchanged: Debian's `ffmpeg` already has the mp3 encoder; CI transcodes a fixture with it.
- Up to 50 MB of audio sits in the worker's in-memory `/tmp` while a job runs; with 4 jobs per instance that fits the 1 GiB limit.
- The app shows `video_too_long` with a hint to paste the recipe text.
