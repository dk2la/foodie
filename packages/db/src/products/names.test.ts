import { describe, expect, it } from "vitest";
import { TRANSLATED_LANGUAGES } from "./languages.js";
import { acceptTranslations, formatNameMap, readProductNames, untranslated } from "./names.js";
import { readProductSeed } from "./seed.js";
import type { ProductSeed } from "./usda.js";

const product = (fdcId: number, name: string): ProductSeed => ({
  fdcId,
  name,
  source: "sr_legacy",
  caloriesPer100g: 0,
  proteinPer100g: 0,
  fatPer100g: 0,
  carbsPer100g: 0,
});

describe("formatNameMap", () => {
  it("writes one name per line ordered by FDC id", () => {
    const text = formatNameMap({ "170000": "Лук репчатый, сырой", "9": "Миндаль" });
    expect(text).toBe('{\n"9":"Миндаль",\n"170000":"Лук репчатый, сырой"\n}\n');
    expect(JSON.parse(text)).toEqual({ "9": "Миндаль", "170000": "Лук репчатый, сырой" });
  });

  it("writes an empty map as {}", () => {
    expect(formatNameMap({})).toBe("{}\n");
  });
});

describe("untranslated", () => {
  it("returns Products without a name, in seed order", () => {
    const seed = [product(3, "Garlic, raw"), product(1, "Onions, raw"), product(2, "Kale, raw")];
    expect(untranslated(seed, { "1": "Лук" }).map((p) => p.fdcId)).toEqual([3, 2]);
  });
});

describe("acceptTranslations", () => {
  it("keeps trimmed names for requested Products and drops the rest", () => {
    const requested = [product(1, "Onions, raw"), product(2, "Garlic, raw")];
    const answer = [
      { fdcId: 1, name: "  Лук репчатый, сырой " },
      { fdcId: 2, name: "   " },
      { fdcId: 99, name: "Чужой" },
      { fdcId: 1, name: "x".repeat(201) },
    ];
    expect(acceptTranslations(requested, answer)).toEqual({ "1": "Лук репчатый, сырой" });
  });
});

describe("committed Product names", () => {
  it("name existing Products only, in every translated language", async () => {
    const seedIds = new Set((await readProductSeed()).map((p) => String(p.fdcId)));
    const names = await readProductNames();
    for (const language of TRANSLATED_LANGUAGES) {
      const ids = Object.keys(names[language]);
      expect(ids.length, language).toBeGreaterThan(1000);
      expect(
        ids.filter((id) => !seedIds.has(id)),
        language,
      ).toEqual([]);
      expect(
        Object.values(names[language]).filter((n) => !n.trim()),
        language,
      ).toEqual([]);
    }
  });
});
