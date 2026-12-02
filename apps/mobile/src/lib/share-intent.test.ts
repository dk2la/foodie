import { describe, expect, it, vi } from "vitest";

// Native modules: the pure routing below needs neither.
vi.mock("expo-router", () => ({ useRouter: vi.fn() }));
vi.mock("expo-share-intent", () => ({ useShareIntentContext: vi.fn() }));

import { isShareIntentLink, sharedImportRoute } from "./share-intent";

describe("sharedImportRoute", () => {
  it("opens Import with a shared link", () => {
    expect(sharedImportRoute({ text: null, webUrl: "https://cooking.example.com/pie" })).toEqual({
      pathname: "/imports/new",
      params: { shared: "https://cooking.example.com/pie" },
    });
  });

  it("opens Import with text that holds a link, so the screen finds it", () => {
    const text = "Look at this one https://www.tiktok.com/@chef/video/1 yum";
    expect(sharedImportRoute({ text, webUrl: null })).toEqual({
      pathname: "/imports/new",
      params: { shared: text },
    });
  });

  it("uses the shared link when there is one", () => {
    expect(
      sharedImportRoute({ text: "https://youtu.be/abc", webUrl: "https://youtu.be/abc" }),
    ).toEqual({ pathname: "/imports/new", params: { shared: "https://youtu.be/abc" } });
  });

  it("opens AI Import with text that has no link", () => {
    const text = "Pancakes: 2 eggs, 200 g flour, 300 ml milk. Whisk and fry.";
    expect(sharedImportRoute({ text, webUrl: null })).toEqual({
      pathname: "/imports/ai",
      params: { text },
    });
  });

  it("ignores an empty share and shared files", () => {
    expect(sharedImportRoute({ text: "  ", webUrl: null })).toBeNull();
    expect(sharedImportRoute({ text: null, webUrl: null })).toBeNull();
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
