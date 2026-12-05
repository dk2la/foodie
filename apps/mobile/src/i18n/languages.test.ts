import { LANGUAGES as API_LANGUAGES } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { LANGUAGES, resolveLanguage, syncLanguage } from "./languages";

describe("LANGUAGES", () => {
  it("are exactly the languages the API accepts", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual([...API_LANGUAGES]);
  });

  it("lists the 10 UI languages with English first", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual([
      "en",
      "ru",
      "fr",
      "es",
      "zh",
      "pt",
      "de",
      "it",
      "ja",
      "ko",
    ]);
  });
});

describe("resolveLanguage", () => {
  it("uses the saved language when it is supported", () => {
    expect(resolveLanguage("de", ["fr"])).toBe("de");
  });

  it("ignores a saved language that is not supported", () => {
    expect(resolveLanguage("xx", ["fr"])).toBe("fr");
  });

  it("follows the first supported system language", () => {
    expect(resolveLanguage(undefined, ["uk", null, "ja", "ru"])).toBe("ja");
  });

  it("falls back to English", () => {
    expect(resolveLanguage(undefined, ["uk", null])).toBe("en");
    expect(resolveLanguage(undefined, [])).toBe("en");
  });
});

describe("syncLanguage", () => {
  it("adopts the language saved on the User, as on a fresh install after sign-in", () => {
    expect(syncLanguage({ saved: "ru", device: "en", savingOnDevice: false })).toEqual({
      adopt: "ru",
    });
  });

  it("saves the device language when the User has none yet", () => {
    expect(syncLanguage({ saved: null, device: "fr", savingOnDevice: false })).toEqual({
      save: "fr",
    });
  });

  it("does nothing when both agree", () => {
    expect(syncLanguage({ saved: "de", device: "de", savingOnDevice: false })).toBeNull();
  });

  it("keeps the device language while a change made on it is still being saved", () => {
    expect(syncLanguage({ saved: "ru", device: "en", savingOnDevice: true })).toBeNull();
    expect(syncLanguage({ saved: null, device: "en", savingOnDevice: true })).toBeNull();
  });
});
