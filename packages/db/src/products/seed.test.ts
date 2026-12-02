import { STORE_SECTIONS } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { readProductSeed } from "./seed.js";

const seed = await readProductSeed();
const byName = (name: string) => seed.find((p) => p.name === name);

describe("readProductSeed", () => {
  it("gives every Product a Store Section from the fixed list", () => {
    const sections = new Set<string>(STORE_SECTIONS);
    expect(seed.filter((p) => !sections.has(p.storeSection))).toEqual([]);
  });

  it("joins the facts to the USDA nutrition by FDC id", () => {
    expect(byName("Onions, raw")).toMatchObject({
      caloriesPer100g: 40,
      pieceWeightG: 110,
      storeSection: "produce",
      pantryStaple: false,
    });
    expect(byName("Egg, whole, raw, fresh")?.pieceWeightG).toBeGreaterThan(40);
    expect(byName("Milk, whole, 3.25% milkfat, with added vitamin D")?.densityGPerMl).toBeCloseTo(
      1.03,
      1,
    );
  });

  it("marks typical staples as Pantry Staples", () => {
    for (const name of [
      "Salt, table",
      "Spices, pepper, black",
      "Oil, olive, salad or cooking",
      "Vinegar, cider",
      "Sugars, granulated",
    ]) {
      expect(byName(name)?.pantryStaple, name).toBe(true);
    }
  });
});
