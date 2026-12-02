import { describe, expect, it } from "vitest";
import { siteLinksFrom } from "./site-links";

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
  });
});
