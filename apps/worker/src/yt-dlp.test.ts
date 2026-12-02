import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VideoFetchError } from "@foodie/api/worker";
import { describe, expect, it } from "vitest";
import { vttToText } from "./subtitles.js";
import { subtitleTrack, type YtDlpExec, ytDlpFetcher } from "./yt-dlp.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFile(join(fixtures, name), "utf8");

/**
 * A fake yt-dlp: answers `--dump-single-json` with saved metadata and "downloads" subtitles
 * by writing a saved VTT file where `--output` points. Records every run's arguments.
 */
function fakeYtDlp({ info, vtt }: { info: string | Error; vtt?: string }) {
  const runs: string[][] = [];
  const exec: YtDlpExec = async (args) => {
    runs.push(args);
    if (args.includes("--dump-single-json")) {
      if (info instanceof Error) throw info;
      return info;
    }
    const output = args[args.indexOf("--output") + 1] ?? "";
    const language = args[args.indexOf("--sub-langs") + 1]?.replace(/^\^|\$$/g, "") ?? "";
    if (vtt !== undefined) {
      await writeFile(output.replace("%(ext)s", `${language.replace(/\\/g, "")}.vtt`), vtt);
    }
    return "";
  };
  return { exec, runs };
}

describe("ytDlpFetcher", () => {
  it("reads a YouTube video's description and the automatic captions of the original speech", async () => {
    const yt = fakeYtDlp({
      info: await fixture("youtube-info.json"),
      vtt: await fixture("youtube-auto.en-orig.vtt"),
    });

    const video = await ytDlpFetcher({ exec: yt.exec })("https://youtu.be/syrniki01");

    expect(video).toEqual({
      url: "https://www.youtube.com/watch?v=syrniki01",
      title: "Syrniki in 10 minutes",
      description: expect.stringContaining("400 g cottage cheese"),
      author: "Babushka's Kitchen",
      subtitles: [
        "so today we're making syrniki",
        "take 400 grams of cottage cheese",
        "fry three minutes on each side & serve",
      ].join("\n"),
      durationSeconds: 312,
    });
    // The thumbnail is never part of what is read.
    expect(JSON.stringify(video)).not.toContain("ytimg");

    const [metadata, subtitles] = yt.runs;
    expect(metadata).toContain("https://youtu.be/syrniki01");
    expect(subtitles).toEqual(
      expect.arrayContaining(["--skip-download", "--write-auto-subs", "--sub-langs", "^en-orig$"]),
    );
    // Only metadata and one subtitle track: no video download.
    expect(yt.runs).toHaveLength(2);
    expect(subtitles).toContain("https://www.youtube.com/watch?v=syrniki01");
  });

  it("reads uploaded subtitles of a TikTok video without a description", async () => {
    const yt = fakeYtDlp({
      info: await fixture("tiktok-info.json"),
      vtt: "WEBVTT\n\n00:00.000 --> 00:02.000\nMix the cottage cheese with an egg\n",
    });

    const video = await ytDlpFetcher({ exec: yt.exec })("https://vm.tiktok.com/ZMabc/");

    expect(video).toMatchObject({
      url: "https://www.tiktok.com/@chef.anna/video/7300000000000000000",
      description: null,
      author: "chef.anna",
      subtitles: "Mix the cottage cheese with an egg",
    });
    expect(yt.runs[1]).toEqual(expect.arrayContaining(["--write-subs", "^eng-US$"]));
  });

  it("keeps the description when the subtitles cannot be read", async () => {
    const info = await fixture("youtube-info.json");
    const exec: YtDlpExec = async (args) => {
      if (args.includes("--dump-single-json")) return info;
      throw new Error("HTTP Error 429: Too Many Requests");
    };

    const video = await ytDlpFetcher({ exec })("https://youtu.be/syrniki01");

    expect(video.subtitles).toBeNull();
    expect(video.description).toContain("cottage cheese");
  });

  it("throws VideoFetchError when yt-dlp cannot read the video", async () => {
    const yt = fakeYtDlp({
      info: new Error("ERROR: [Instagram] abc: Requested content is not available"),
    });

    await expect(
      ytDlpFetcher({ exec: yt.exec })("https://www.instagram.com/reel/abc/"),
    ).rejects.toBeInstanceOf(VideoFetchError);
  });
});

describe("subtitleTrack", () => {
  it("prefers uploaded subtitles in the spoken language", () => {
    expect(
      subtitleTrack({
        language: "ru",
        subtitles: { en: [{}], "ru-RU": [{}] },
        automatic_captions: { "ru-orig": [{}] },
      }),
    ).toEqual({ language: "ru-RU", automatic: false });
  });

  it("never picks a machine translation of the automatic captions", () => {
    expect(subtitleTrack({ automatic_captions: { de: [{}], fr: [{}] } })).toBeNull();
    expect(subtitleTrack({ language: "fr", automatic_captions: { de: [{}], fr: [{}] } })).toEqual({
      language: "fr",
      automatic: true,
    });
    expect(subtitleTrack({})).toBeNull();
  });
});

describe("vttToText", () => {
  it("drops cue settings, tags and the lines rolling captions repeat", async () => {
    expect(vttToText(await fixture("youtube-auto.en-orig.vtt")).split("\n")).toEqual([
      "so today we're making syrniki",
      "take 400 grams of cottage cheese",
      "fry three minutes on each side & serve",
    ]);
  });

  it("keeps numbered cues and NOTE blocks out", () => {
    const vtt =
      "WEBVTT\n\nNOTE made by hand\n\n1\n00:00.000 --> 00:01.000\n<v Anna>Hello</v>\n\n2\n00:01.000 --> 00:02.000\nAdd salt\n";
    expect(vttToText(vtt)).toBe("Hello\nAdd salt");
  });
});
