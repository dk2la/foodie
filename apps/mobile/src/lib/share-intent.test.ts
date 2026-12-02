import { describe, expect, it } from "vitest";
import { importRouteForShare, isShareIntentLink } from "./share-intent";

describe("importRouteForShare", () => {
  it("opens Import with a shared recipe-site link", () => {
    expect(importRouteForShare({ text: "https://kitchen.example/mac/" })).toEqual({
      pathname: "/imports/new",
      params: { shared: "https://kitchen.example/mac/" },
    });
  });

  it("opens Import with a video link, which Import sends to AI Import", () => {
    expect(
      importRouteForShare({ text: "Watch this! https://www.tiktok.com/@chef/video/7300 #pasta" }),
    ).toEqual({
      pathname: "/imports/new",
      params: { shared: "https://www.tiktok.com/@chef/video/7300" },
    });
  });

  it("takes the link the share library found when the text has none", () => {
    expect(importRouteForShare({ text: null, webUrl: "https://kitchen.example/mac/" })).toEqual({
      pathname: "/imports/new",
      params: { shared: "https://kitchen.example/mac/" },
    });
  });

  it("opens AI Import with shared text that has no link", () => {
    const text = "Pancakes\n200 g flour\n2 eggs\nMix and fry.";
    expect(importRouteForShare({ text: `  ${text}  ` })).toEqual({
      pathname: "/imports/ai",
      params: { text },
    });
  });

  it("cuts long shared text to what AI Import accepts", () => {
    const route = importRouteForShare({ text: "a b ".repeat(15_000) });
    expect(route).toEqual({ pathname: "/imports/ai", params: { text: expect.any(String) } });
    expect(route?.params).toHaveProperty("text.length", 20_000);
  });

  it("ignores an empty share", () => {
    expect(importRouteForShare({ text: "   " })).toBeNull();
    expect(importRouteForShare({})).toBeNull();
  });
});

describe("isShareIntentLink", () => {
  it("matches the link the iOS share extension opens the app with", () => {
    expect(isShareIntentLink("foodie://dataUrl=foodieShareKey?nonce=1#weburl")).toBe(true);
    expect(isShareIntentLink("dataUrl=foodieShareKey#text")).toBe(true);
  });

  it("leaves other links to the router", () => {
    expect(isShareIntentLink("/r/abc")).toBe(false);
    expect(isShareIntentLink("https://foodie-site.pages.dev/r/abc")).toBe(false);
  });
});
