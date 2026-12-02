import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VideoFetchError, type VideoFetcher } from "@foodie/api/worker";
import { vttToText } from "./subtitles.js";

// Reads a video link with yt-dlp (ADR 0010, ADR 0052): the page's metadata first, then one
// subtitle track. Only text: the video and its thumbnail are never downloaded; its audio only
// when there is no text (audio.ts, ADR 0057).

/** Runs yt-dlp with `args`; resolves with its stdout, rejects on a failed exit or timeout. */
export type YtDlpExec = (args: string[]) => Promise<string>;

/** How long one yt-dlp run may take. */
const YT_DLP_TIMEOUT_MS = 90_000;

export const execYtDlp: YtDlpExec = (args) =>
  new Promise((resolve, reject) => {
    execFile(
      "yt-dlp",
      args,
      { timeout: YT_DLP_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`yt-dlp failed: ${String(stderr).trim().slice(-500)}`));
        else resolve(stdout);
      },
    );
  });

/**
 * Options for every run: ignore any config file, read one video (not its playlist), and run
 * YouTube's player JavaScript with the image's Node.js.
 */
export const BASE_ARGS = [
  "--ignore-config",
  "--no-playlist",
  "--no-warnings",
  "--js-runtimes",
  "node",
];

/** A video whose formats cannot be read still has its metadata, which is all text needs. */
const COMMON_ARGS = [...BASE_ARGS, "--ignore-no-formats-error"];

/** The part of yt-dlp's `--dump-single-json` output the import reads. */
type YtDlpInfo = {
  webpage_url?: string | null;
  title?: string | null;
  description?: string | null;
  uploader?: string | null;
  channel?: string | null;
  /** The spoken language, when the platform says (YouTube does). */
  language?: string | null;
  /** Uploaded subtitles by language. */
  subtitles?: Record<string, unknown[]> | null;
  /** Automatic captions by language: the original speech plus machine translations. */
  automatic_captions?: Record<string, unknown[]> | null;
  /** Length in seconds, when known. */
  duration?: number | null;
};

export type SubtitleTrack = { language: string; automatic: boolean };

/**
 * The subtitle track to read: uploaded subtitles in the spoken language, else any uploaded
 * ones, else the automatic captions of the original speech (never a machine translation).
 */
export function subtitleTrack(info: YtDlpInfo): SubtitleTrack | null {
  const spoken = info.language ?? null;
  const languages = (tracks: Record<string, unknown[]> | null | undefined) =>
    Object.entries(tracks ?? {})
      .filter(([language, formats]) => language !== "live_chat" && formats.length > 0)
      .map(([language]) => language);

  const uploaded = languages(info.subtitles);
  const uploadedPick =
    (spoken && uploaded.find((l) => l === spoken || l.startsWith(`${spoken}-`))) || uploaded[0];
  if (uploadedPick) return { language: uploadedPick, automatic: false };

  const automatic = languages(info.automatic_captions);
  const original =
    automatic.find((l) => l.endsWith("-orig")) ??
    (spoken ? automatic.find((l) => l === spoken) : undefined) ??
    (automatic.length === 1 ? automatic[0] : undefined);
  return original ? { language: original, automatic: true } : null;
}

/** A yt-dlp-backed `VideoFetcher`; tests pass a fake `exec` that never touches the network. */
export function ytDlpFetcher({
  exec = execYtDlp,
  tmpRoot = tmpdir(),
}: {
  exec?: YtDlpExec;
  tmpRoot?: string;
} = {}): VideoFetcher {
  return async (url) => {
    let info: YtDlpInfo;
    try {
      info = JSON.parse(await exec([...COMMON_ARGS, "--dump-single-json", url])) as YtDlpInfo;
    } catch (error) {
      throw new VideoFetchError(`Reading ${url} failed: ${(error as Error).message}`);
    }
    const pageUrl = info.webpage_url || url;
    return {
      url: pageUrl,
      title: info.title || null,
      description: info.description || null,
      author: info.uploader || info.channel || null,
      subtitles: await readSubtitles(exec, tmpRoot, pageUrl, subtitleTrack(info)),
      durationSeconds: typeof info.duration === "number" ? info.duration : null,
    };
  };
}

/** The track's text, or null when there is none or it cannot be read (the description may do). */
async function readSubtitles(
  exec: YtDlpExec,
  tmpRoot: string,
  url: string,
  track: SubtitleTrack | null,
): Promise<string | null> {
  if (!track) return null;
  const dir = await mkdtemp(join(tmpRoot, "subtitles-"));
  try {
    await exec([
      ...COMMON_ARGS,
      "--skip-download",
      track.automatic ? "--write-auto-subs" : "--write-subs",
      // --sub-langs takes regular expressions.
      "--sub-langs",
      `^${track.language.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "--sub-format",
      "vtt/best",
      "--convert-subs",
      "vtt",
      "--output",
      join(dir, "video.%(ext)s"),
      url,
    ]);
    const file = (await readdir(dir)).find((name) => name.endsWith(".vtt"));
    if (!file) return null;
    const text = vttToText(await readFile(join(dir, file), "utf8"));
    return text === "" ? null : text;
  } catch (error) {
    console.warn(`Reading subtitles of ${url} failed`, error);
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
