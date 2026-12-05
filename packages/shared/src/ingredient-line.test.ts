import { describe, expect, it } from "vitest";
import { parseIngredientLine } from "./ingredient-line.js";

describe("parseIngredientLine", () => {
  it.each([
    // Metric units stay as they are.
    ["200 g flour", { amount: 200, unit: "g" }, "flour", null],
    ["200g flour", { amount: 200, unit: "g" }, "flour", null],
    ["1.5 kg potatoes", { amount: 1.5, unit: "kg" }, "potatoes", null],
    ["1,5 kg potatoes", { amount: 1.5, unit: "kg" }, "potatoes", null],
    ["500 ml milk", { amount: 500, unit: "ml" }, "milk", null],
    ["1 l water", { amount: 1, unit: "l" }, "water", null],
    ["2 dl cream", { amount: 200, unit: "ml" }, "cream", null],
    // Spoons.
    ["1 tsp salt", { amount: 1, unit: "tsp" }, "salt", null],
    ["2 Tbsp. olive oil", { amount: 2, unit: "tbsp" }, "olive oil", null],
    ["1 tablespoon sugar", { amount: 1, unit: "tbsp" }, "sugar", null],
    // Fractions, unicode fractions, mixed numbers.
    ["1/2 tsp pepper", { amount: 0.5, unit: "tsp" }, "pepper", null],
    ["½ tsp pepper", { amount: 0.5, unit: "tsp" }, "pepper", null],
    ["1½ tbsp butter", { amount: 1.5, unit: "tbsp" }, "butter", null],
    ["1 ½ tbsp butter", { amount: 1.5, unit: "tbsp" }, "butter", null],
    ["1 1/2 tbsp butter", { amount: 1.5, unit: "tbsp" }, "butter", null],
    ["1⁄4 tsp nutmeg", { amount: 0.25, unit: "tsp" }, "nutmeg", null],
    // Ranges take the upper bound: enough to buy.
    ["2-3 carrots", { amount: 3, unit: "pcs" }, "carrots", null],
    ["2 – 3 carrots", { amount: 3, unit: "pcs" }, "carrots", null],
    ["2 to 3 carrots", { amount: 3, unit: "pcs" }, "carrots", null],
    // A count without a unit is pieces.
    ["2 eggs", { amount: 2, unit: "pcs" }, "eggs", null],
    // Non-metric units become metric.
    ["1 cup flour", { amount: 240, unit: "ml" }, "flour", null],
    ["2 cups of milk", { amount: 480, unit: "ml" }, "milk", null],
    ["8 oz cheddar", { amount: 225, unit: "g" }, "cheddar", null],
    ["1 lb ground beef", { amount: 455, unit: "g" }, "ground beef", null],
    // Notes after a comma or in parentheses.
    ["1 onion, finely chopped", { amount: 1, unit: "pcs" }, "onion", "finely chopped"],
    ["100 g butter (softened)", { amount: 100, unit: "g" }, "butter", "softened"],
    ["Salt to taste", null, "Salt", "to taste"],
    ["Salt", null, "Salt", null],
    // Other languages.
    ["200 г муки", { amount: 200, unit: "g" }, "муки", null],
    ["2 ст. л. сахара", { amount: 2, unit: "tbsp" }, "сахара", null],
    ["1 ч.л. соли", { amount: 1, unit: "tsp" }, "соли", null],
    ["Мука — 300 г", { amount: 300, unit: "g" }, "Мука", null],
    ["Соль по вкусу", null, "Соль", "по вкусу"],
    ["2 EL Zucker", { amount: 2, unit: "tbsp" }, "Zucker", null],
    ["250 g de farine", { amount: 250, unit: "g" }, "farine", null],
    ["2 cucharadas de aceite", { amount: 2, unit: "tbsp" }, "aceite", null],
    ["2 cucchiai di olio", { amount: 2, unit: "tbsp" }, "olio", null],
    ["醤油 大さじ2", { amount: 2, unit: "tbsp" }, "醤油", null],
    ["玉ねぎ 1個", { amount: 1, unit: "pcs" }, "玉ねぎ", null],
    ["2个鸡蛋", { amount: 2, unit: "pcs" }, "鸡蛋", null],
    ["양파 1개", { amount: 1, unit: "pcs" }, "양파", null],
  ] as const)("%s", (line, quantity, name, note) => {
    expect(parseIngredientLine(line)).toEqual({ quantity, name, note });
  });

  it("does not take a word starting with a unit letter for the unit", () => {
    expect(parseIngredientLine("2 large eggs")).toEqual({
      quantity: { amount: 2, unit: "pcs" },
      name: "large eggs",
      note: null,
    });
    expect(parseIngredientLine("3 garlic cloves")).toMatchObject({ name: "garlic cloves" });
  });

  it("keeps the whole line as the name when nothing is left after the quantity", () => {
    expect(parseIngredientLine("200 g")).toEqual({
      quantity: { amount: 200, unit: "g" },
      name: "200 g",
      note: null,
    });
  });

  it("drops a zero amount and tidies whitespace and bullets", () => {
    expect(parseIngredientLine("  •  0 g   sugar ")).toEqual({
      quantity: null,
      name: "sugar",
      note: null,
    });
  });
});
