// Video AI Import (ADR 0010, ADR 0052, ADR 0058): the worker reads a video page's text (title,
// description, subtitles) with yt-dlp and the job feeds it to the same pipeline as pasted
// text. Only a video with neither description nor subtitles has its audio downloaded, and only
// for the request: it goes to a multimodal model and is never stored.

/** What the worker reads from a video link. */
export type VideoInfo = {
  /** The video's canonical link, kept as the Recipe's Source. */
  url: string;
  title: string | null;
  description: string | null;
  /** The channel or account that posted the video. */
  author: string | null;
  /** The subtitles (uploaded, else automatic) as plain text; null when there are none. */
  subtitles: string | null;
  /** The video's length, when the platform says. */
  durationSeconds: number | null;
};

/** Reads a video link; throws `VideoFetchError` when the video cannot be read. */
export type VideoFetcher = (url: string) => Promise<VideoInfo>;

/** The video is private, removed, or its platform refused the download. */
export class VideoFetchError extends Error {}

/** A video's soundtrack, small enough to send to a multimodal model. */
export type VideoAudio = { data: Uint8Array; mediaType: "audio/mpeg" };

/**
 * Downloads a video's audio (cut to `MAX_VIDEO_AUDIO_SECONDS`) for one model request; throws
 * `VideoTooLongError` over the size limit and `VideoFetchError` when it cannot be read.
 */
export type AudioFetcher = (url: string) => Promise<VideoAudio>;

/** The longest video whose audio is sent to the model: longer ones fail as `video_too_long`. */
export const MAX_VIDEO_AUDIO_SECONDS = 15 * 60;

/** The video is over the length or download size AI Import accepts for its audio. */
export class VideoTooLongError extends Error {}

/** The API process has no yt-dlp: video jobs run in the worker (apps/worker). */
export const noVideoFetcher: VideoFetcher = async () => {
  throw new VideoFetchError("Video import runs in the worker (apps/worker)");
};

/** The API process has no yt-dlp or ffmpeg: video audio is read in the worker (apps/worker). */
export const noAudioFetcher: AudioFetcher = async () => {
  throw new VideoFetchError("Video import runs in the worker (apps/worker)");
};

/** The most video text sent to the model, in characters: a long description plus subtitles. */
export const MAX_VIDEO_TEXT = 40_000;

/**
 * The text the model reads for a video, or null when it has neither description nor
 * subtitles (the title alone is no recipe): then the model listens to its audio.
 */
export function videoText(info: VideoInfo): string | null {
  const description = info.description?.trim() ?? "";
  const subtitles = info.subtitles?.trim() ?? "";
  if (description === "" && subtitles === "") return null;
  const parts: string[] = [];
  if (info.title?.trim()) parts.push(`Title: ${info.title.trim()}`);
  if (info.author?.trim()) parts.push(`Author: ${info.author.trim()}`);
  if (description) parts.push(`Description:\n${description}`);
  if (subtitles) parts.push(`Subtitles:\n${subtitles}`);
  return parts.join("\n\n").slice(0, MAX_VIDEO_TEXT);
}

/** What the model reads beside a video's audio: its title and channel. */
export function videoAudioText(info: VideoInfo): string {
  const parts: string[] = [];
  if (info.title?.trim()) parts.push(`Title: ${info.title.trim()}`);
  if (info.author?.trim()) parts.push(`Author: ${info.author.trim()}`);
  parts.push("The attached audio is the video's soundtrack.");
  return parts.join("\n\n");
}
