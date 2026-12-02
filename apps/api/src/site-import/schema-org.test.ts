import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { readSchemaOrgRecipe } from "./schema-org.js";

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("readSchemaOrgRecipe", () => {
  it("reads a Recipe from a JSON-LD @graph, skipping broken blocks", async () => {
    expect(readSchemaOrgRecipe(await fixture("json-ld-graph.html"))).toEqual({
      title: "Mac & cheese",
      description: "Creamy, cheesy and quick.",
      author: "Jane Cook",
      language: "en",
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 60,
      totalMinutes: 75,
      cuisine: "American",
      ingredients: [
        "200 g macaroni",
        "2 cups milk",
        "1 1/2 cups grated cheddar, divided",
        "2 g xqzvwk",
      ],
      steps: ["Boil the macaroni.", "Drain it.", "Stir in the milk and cheese & serve."],
    });
  });

  it("reads a Recipe typed with several types, with string instructions", async () => {
    expect(readSchemaOrgRecipe(await fixture("json-ld-plain.html"))).toEqual({
      title: "Simple soup",
      description: "",
      author: "Ann, Bob",
      language: null,
      servings: 6,
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
      cuisine: null,
      ingredients: ["1 onion, chopped", "Salt to taste"],
      steps: ["Chop the onion.", "Cook it in water.", "Season."],
    });
  });

  it("reads a Recipe from microdata", async () => {
    expect(readSchemaOrgRecipe(await fixture("microdata.html"))).toEqual({
      title: "Сырники",
      description: "Пышные сырники на завтрак.",
      author: "Мария",
      language: "ru",
      servings: 2,
      prepMinutes: null,
      cookMinutes: 20,
      totalMinutes: null,
      cuisine: null,
      ingredients: ["Творог — 400 г", "1 яйцо", "2 ст. л. сахара"],
      steps: ["Смешайте творог, яйцо и сахар.", "Обжарьте сырники."],
    });
  });

  it("finds nothing on a page without a Recipe", async () => {
    expect(readSchemaOrgRecipe(await fixture("no-recipe.html"))).toBeNull();
    expect(readSchemaOrgRecipe("not html at all")).toBeNull();
  });
});
