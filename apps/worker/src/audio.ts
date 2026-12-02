import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AudioFetcher,
  MAX_VIDEO_AUDIO_SECONDS,
  VideoFetchError,
  VideoTooLongError,
} from "@foodie/api/worker";
import { BASE_ARGS, execYtDlp, type YtDlpExec } from "./yt-dlp.js";

// The audio of a video with neither description nor subtitles (ADR 0059): yt-dlp downloads
// only an audio stream, ffmpeg turns it into small mono mp3 for the multimodal model. Both live
// in a temporary directory that is removed before the fetcher returns; nothing is stored.

/** Runs ffmpeg with `args`; rejects on a failed exit or timeout. */
export type FfmpegExec = (args: string[]) => Promise<void>;

/** The largest download accepted: about 15 minutes of the best audio stream, with room. */
export const MAX_AUDIO_DOWNLOAD_BYTES = 50 * 1024 * 1024;

/** How long transcoding may take; 15 minutes of audio take a few seconds. */
const FFMPEG_TIMEOUT_MS = 60_000;

const execFfmpeg: FfmpegExec = (args) =>
  new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS }, (error, _stdout, stderr) => {
      if (error) reject(new Error(`ffmpeg failed: ${String(stderr).trim().slice(-500)}`));
      else resolve();
    });
  });

/**
 * An `AudioFetcher` backed by yt-dlp and ffmpeg; tests pass fakes for either. The model hears
 * 16 kHz mono mp3 at 32 kbit/s (speech stays clear; 15 minutes are under 4 MB), cut to
 * `MAX_VIDEO_AUDIO_SECONDS` in case the platform did not say how long the video is.
 */
export function audioFetcher({
  ytDlp = execYtDlp,
  ffmpeg = execFfmpeg,
  tmpRoot = tmpdir(),
}: {
  ytDlp?: YtDlpExec;
  ffmpeg?: FfmpegExec;
  tmpRoot?: string;
} = {}): AudioFetcher {
  return async (url) => {
    const dir = await mkdtemp(join(tmpRoot, "audio-"));
    try {
      let stdout: string;
      try {
        stdout = await ytDlp([
          ...BASE_ARGS,
          // An audio-only stream; where the platform has none (often TikTok and Instagram),
          // the smallest file with sound, whose picture ffmpeg drops.
          "--format",
          "bestaudio/worst",
          "--max-filesize",
          String(MAX_AUDIO_DOWNLOAD_BYTES),
          "--no-part",
          "--output",
          join(dir, "source.%(ext)s"),
          url,
        ]);
      } catch (error) {
        throw new VideoFetchError(
          `Downloading the audio of ${url} failed: ${(error as Error).message}`,
        );
      }
      const source = (await readdir(dir)).find((name) => name.startsWith("source."));
      if (!source) {
        // yt-dlp skips a file over --max-filesize and still succeeds.
        if (/max-filesize/.test(stdout)) {
          throw new VideoTooLongError(
            `The audio of ${url} is over ${MAX_AUDIO_DOWNLOAD_BYTES} bytes`,
          );
        }
        throw new VideoFetchError(`yt-dlp downloaded no audio of ${url}`);
      }

      const audio = join(dir, "audio.mp3");
      try {
        await ffmpeg([
          "-nostdin",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          join(dir, source),
          "-vn",
          "-map_metadata",
          "-1",
          "-t",
          String(MAX_VIDEO_AUDIO_SECONDS),
          "-ac",
          "1",
          "-ar",
          "16000",
          "-c:a",
          "libmp3lame",
          "-b:a",
          "32k",
          // No ID3 tag: plain mp3 frames.
          "-id3v2_version",
          "0",
          audio,
        ]);
      } catch (error) {
        // Most often a video without sound.
        throw new VideoFetchError(
          `Transcoding the audio of ${url} failed: ${(error as Error).message}`,
        );
      }
      return { data: new Uint8Array(await readFile(audio)), mediaType: "audio/mpeg" };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
