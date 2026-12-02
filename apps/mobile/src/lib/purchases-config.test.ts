import { describe, expect, it } from "vitest";
import { revenueCatKeyFrom } from "./purchases-config";

const extra = { revenueCatAppleKey: "appl_test", revenueCatGoogleKey: "goog_test" };

describe("revenueCatKeyFrom", () => {
  it("picks the public SDK key of the platform's store", () => {
    expect(revenueCatKeyFrom(extra, "ios")).toBe("appl_test");
    expect(revenueCatKeyFrom(extra, "android")).toBe("goog_test");
  });

  it("is undefined without a key, so purchases stay off", () => {
    expect(revenueCatKeyFrom(undefined, "ios")).toBeUndefined();
    expect(revenueCatKeyFrom({ revenueCatAppleKey: "" }, "ios")).toBeUndefined();
    expect(revenueCatKeyFrom(extra, "web")).toBeUndefined();
  });
});
