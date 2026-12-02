import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_VIDEO_AUDIO_SECONDS, VideoFetchError, VideoTooLongError } from "@foodie/api/worker";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { audioFetcher, type FfmpegExec, MAX_AUDIO_DOWNLOAD_BYTES } from "./audio.js";
import type { YtDlpExec } from "./yt-dlp.js";

const URL = "https://www.tiktok.com/@chef.anna/video/7300000000000000000";
/** One second of a tone as Opus in WebM, like YouTube's audio-only streams. */
const TONE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "tone.webm");

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();

/** A fake yt-dlp that "downloads" the fixture where `--output` points, or not at all. */
function fakeYtDlp(behavior: "download" | "too_large" | Error = "download") {
  const runs: string[][] = [];
  const exec: YtDlpExec = async (args) => {
    runs.push(args);
    if (behavior instanceof Error) throw behavior;
    if (behavior === "too_large") {
      return "[download] File is larger than max-filesize (60000000 bytes > 52428800 bytes). Aborting.\n";
    }
    const output = args[args.indexOf("--output") + 1] ?? "";
    await copyFile(TONE, output.replace("%(ext)s", "webm"));
    return "";
  };
  return { exec, runs };
}

/** A fake ffmpeg that writes a few bytes to its output (the last argument). */
function fakeFfmpeg(fails = false) {
  const runs: string[][] = [];
  const exec: FfmpegExec = async (args) => {
    runs.push(args);
    if (fails) throw new Error("ffmpeg failed: Output file does not contain any stream");
    await writeFile(args.at(-1) ?? "", new Uint8Array([0xff, 0xf3, 0x44, 0xc4]));
  };
  return { exec, runs };
}

describe("audioFetcher", () => {
  let tmpRoot: string;
  beforeEach(async () => {
    tmpRoot = await mkdtemp(join(tmpdir(), "audio-test-"));
  });
  afterEach(async () => {
    await rm(tmpRoot, { recursive: true, force: true });
  });

  it("downloads only the audio under the size limit, transcodes it to mono mp3 and keeps nothing", async () => {
    const yt = fakeYtDlp();
    const ff = fakeFfmpeg();

    const audio = await audioFetcher({ ytDlp: yt.exec, ffmpeg: ff.exec, tmpRoot })(URL);

    expect(audio).toEqual({
      data: new Uint8Array([0xff, 0xf3, 0x44, 0xc4]),
      mediaType: "audio/mpeg",
    });
    const [download] = yt.runs;
    expect(download).toEqual(
      expect.arrayContaining([
        "--format",
        "bestaudio/worst",
        "--max-filesize",
        String(MAX_AUDIO_DOWNLOAD_BYTES),
        URL,
      ]),
    );
    // A missing format must fail the download, not pass silently.
    expect(download).not.toContain("--ignore-no-formats-error");
    const [transcode] = ff.runs;
    expect(transcode).toEqual(
      expect.arrayContaining([
        "-vn",
        "-ac",
        "1",
        "-c:a",
        "libmp3lame",
        "-t",
        String(MAX_VIDEO_AUDIO_SECONDS),
      ]),
    );
    expect(transcode?.[transcode.indexOf("-i") + 1]).toMatch(/source\.webm$/);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("throws VideoTooLongError when the download is over the size limit", async () => {
    const ff = fakeFfmpeg();
    const fetch = audioFetcher({ ytDlp: fakeYtDlp("too_large").exec, ffmpeg: ff.exec, tmpRoot });

    await expect(fetch(URL)).rejects.toBeInstanceOf(VideoTooLongError);
    expect(ff.runs).toEqual([]);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("throws VideoFetchError when yt-dlp fails", async () => {
    const yt = fakeYtDlp(new Error("yt-dlp failed: ERROR: Requested format is not available"));
    const fetch = audioFetcher({ ytDlp: yt.exec, ffmpeg: fakeFfmpeg().exec, tmpRoot });

    await expect(fetch(URL)).rejects.toBeInstanceOf(VideoFetchError);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("throws VideoFetchError when the audio cannot be transcoded, e.g. a silent video", async () => {
    const fetch = audioFetcher({ ytDlp: fakeYtDlp().exec, ffmpeg: fakeFfmpeg(true).exec, tmpRoot });

    await expect(fetch(URL)).rejects.toBeInstanceOf(VideoFetchError);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  // The worker image has ffmpeg; CI checks its mp3 encoder there. Locally it may be missing.
  it.skipIf(!hasFfmpeg)("transcodes real audio with ffmpeg into mp3", async () => {
    const audio = await audioFetcher({ ytDlp: fakeYtDlp().exec, tmpRoot })(URL);

    expect(audio.mediaType).toBe("audio/mpeg");
    // An mp3 frame starts with 11 set sync bits (no ID3 tag: metadata is dropped).
    expect(audio.data[0]).toBe(0xff);
    expect((audio.data[1] ?? 0) & 0xe0).toBe(0xe0);
    // One second at 32 kbit/s: about 4 KB.
    expect(audio.data.length).toBeGreaterThan(1000);
    expect(audio.data.length).toBeLessThan(10_000);
    expect(await readdir(tmpRoot)).toEqual([]);
  });
});
