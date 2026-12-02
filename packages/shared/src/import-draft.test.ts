import { describe, expect, it } from "vitest";
import { videoPlatformOf } from "./import-draft.js";

describe("videoPlatformOf", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["https://m.youtube.com/shorts/abc", "youtube"],
    ["https://www.tiktok.com/@chef/video/7300000000000000000", "tiktok"],
    ["https://vm.tiktok.com/ZMabc/", "tiktok"],
    ["https://www.instagram.com/reel/Cabc123/", "instagram"],
    ["http://instagram.com/p/Cabc123/", "instagram"],
  ])("knows %s", (link, platform) => {
    expect(videoPlatformOf(link)).toBe(platform);
  });

  it.each([
    "https://www.allrecipes.com/recipe/1/",
    "https://notyoutube.com/watch?v=1",
    "https://youtube.com.evil.example/watch",
    "ftp://youtube.com/x",
    "not a link",
  ])("is null for %s", (link) => {
    expect(videoPlatformOf(link)).toBeNull();
  });
});
