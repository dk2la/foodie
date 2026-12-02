// Video AI Import (ADR 0010, ADR 0046): the worker reads a video page's text (title,
// description, subtitles) with yt-dlp and the job feeds it to the same pipeline as pasted
// text. The video itself and its thumbnail are never downloaded or stored.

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
};

/** Reads a video link; throws `VideoFetchError` when the video cannot be read. */
export type VideoFetcher = (url: string) => Promise<VideoInfo>;

/** The video is private, removed, or its platform refused the download. */
export class VideoFetchError extends Error {}

/** The API process has no yt-dlp: video jobs run in the worker (apps/worker). */
export const noVideoFetcher: VideoFetcher = async () => {
  throw new VideoFetchError("Video import runs in the worker (apps/worker)");
};

/** The most video text sent to the model, in characters: a long description plus subtitles. */
export const MAX_VIDEO_TEXT = 40_000;

/**
 * The text the model reads for a video, or null when it has neither description nor
 * subtitles (the title alone is no recipe). Seam for #66: such a video's audio is transcribed.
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
