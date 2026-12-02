import { describe, expect, it } from "vitest";
import { LANGUAGES, resolveLanguage } from "./languages";

describe("LANGUAGES", () => {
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
