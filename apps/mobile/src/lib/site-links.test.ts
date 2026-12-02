import { describe, expect, it } from "vitest";
import { recipeLinkFrom, recipeLinkShare, siteLinksFrom } from "./site-links";

describe("siteLinksFrom", () => {
  it("builds the page URLs from the site URL in the build config extra", () => {
    expect(siteLinksFrom({ siteUrl: "https://site.example.com/" })).toEqual({
      privacy: "https://site.example.com/privacy",
      terms: "https://site.example.com/terms",
      support: "https://site.example.com/support",
    });
  });

  it("throws when the build config has no site URL", () => {
    expect(() => siteLinksFrom(undefined)).toThrow(/siteUrl/);
    expect(() => siteLinksFrom({ siteUrl: "" })).toThrow(/siteUrl/);
    expect(() => recipeLinkFrom(undefined, "x")).toThrow(/siteUrl/);
  });
});

describe("recipeLinkFrom", () => {
  it("links to /r/<id> on the site, the path the app and the site both handle", () => {
    const id = "c47a1000-0000-4000-8000-000000000001";
    expect(recipeLinkFrom({ siteUrl: "https://site.example.com/" }, id)).toBe(
      `https://site.example.com/r/${id}`,
    );
  });
});

describe("recipeLinkShare", () => {
  const url = "https://site.example.com/r/1";

  it("gives iOS the link as a URL and the title as text", () => {
    expect(recipeLinkShare("Shakshuka", url, "ios")).toEqual({ message: "Shakshuka", url });
  });

  it("puts the link into the text on Android", () => {
    expect(recipeLinkShare("Shakshuka", url, "android")).toEqual({
      message: `Shakshuka\n${url}`,
    });
  });
});
