import { describe, expect, it } from "vitest";
import { LANGUAGES } from "./languages";
import { resources } from "./resources";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[prefix + key, value]] : leaves(value, `${prefix}${key}.`),
  );
}

const placeholders = (text: string) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]);

const english = new Map(leaves(resources.en.translation));

describe.each(LANGUAGES.map((l) => l.code))("locale %s", (code) => {
  const strings = leaves(resources[code].translation);

  it("has exactly the same keys as English", () => {
    expect(strings.map(([key]) => key).sort()).toEqual([...english.keys()].sort());
  });

  it("has no empty strings", () => {
    expect(strings.filter(([, text]) => text.trim() === "")).toEqual([]);
  });

  it("keeps the English placeholders", () => {
    for (const [key, text] of strings) {
      expect(placeholders(text).sort(), key).toEqual(placeholders(english.get(key) ?? "").sort());
    }
  });
});
