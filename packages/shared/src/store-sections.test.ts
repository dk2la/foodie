import { describe, expect, it } from "vitest";
import { LANGUAGES } from "./languages.js";
import { STORE_SECTIONS, storeSectionName } from "./store-sections.js";

describe("storeSectionName", () => {
  it("names a Store Section in the UI language", () => {
    expect(storeSectionName("dairy", "en")).toBe("Dairy & eggs");
    expect(storeSectionName("produce", "ru")).toBe("Овощи и фрукты");
    expect(storeSectionName("frozen", "ja")).toBe("冷凍食品");
  });

  it.each(LANGUAGES)("gives every Store Section a distinct name in %s", (language) => {
    const names = STORE_SECTIONS.map((section) => storeSectionName(section, language));
    expect(names.every((name) => name.trim().length > 0)).toBe(true);
    expect(new Set(names).size).toBe(STORE_SECTIONS.length);
  });
});
