import { type ImportDraft, recipeInputSchema } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  draftToForm,
  importJobFailureKey,
  linkFromText,
  pasteTextFallback,
  siteImportOutcome,
} from "./import-draft";

const draft: ImportDraft = {
  id: "d1",
  createdAt: "2026-12-01T10:00:00.000Z",
  source: { url: "https://kitchen.example/mac/", author: "Jane Cook" },
  title: "Mac & cheese",
  description: "",
  servings: 4,
  prepMinutes: null,
  cookMinutes: null,
  totalMinutes: 30,
  cuisine: null,
  ingredientGroups: [
    {
      name: null,
      ingredients: [
        {
          key: "i1",
          line: "200 g macaroni",
          name: "macaroni",
          productId: "00000000-0000-4000-8000-000000000001",
          productName: "Macaroni",
          quantity: { amount: 200, unit: "g" },
          note: null,
        },
        {
          key: "i2",
          line: "2 g xqzvwk",
          name: "xqzvwk",
          productId: null,
          productName: null,
          quantity: { amount: 2, unit: "g" },
          note: null,
        },
      ],
    },
  ],
  steps: [{ text: "Boil the macaroni.", timerSeconds: null, ingredientKeys: ["i1"] }],
};

describe("linkFromText", () => {
  it("takes the pasted link as is", () => {
    expect(linkFromText("  https://kitchen.example/mac/ ")).toBe("https://kitchen.example/mac/");
  });

  it("adds https to a bare address", () => {
    expect(linkFromText("kitchen.example/mac")).toBe("https://kitchen.example/mac");
  });

  it("finds the link inside shared text", () => {
    expect(linkFromText("Look at this! https://kitchen.example/mac/ so good")).toBe(
      "https://kitchen.example/mac/",
    );
  });

  it("rejects text that is not a link", () => {
    expect(linkFromText("")).toBeNull();
    expect(linkFromText("mac and cheese")).toBeNull();
    expect(linkFromText("macaroni")).toBeNull();
    expect(linkFromText("ftp://kitchen.example/mac")).toBeNull();
  });
});

describe("siteImportOutcome", () => {
  it("opens the Import Draft", () => {
    expect(siteImportOutcome(201, draft)).toEqual({ kind: "draft", draft });
  });

  it("offers AI Import when the page has no Recipe markup", () => {
    expect(siteImportOutcome(422, { error: "no recipe found" })).toEqual({ kind: "no-recipe" });
  });

  it("says the page could not be opened", () => {
    expect(siteImportOutcome(422, { error: "page unavailable", reason: "blocked" })).toEqual({
      kind: "unavailable",
    });
    expect(siteImportOutcome(400, { error: "invalid url" })).toEqual({ kind: "invalid-link" });
  });

  it("throws on anything else", () => {
    expect(() => siteImportOutcome(500, {})).toThrow(/500/);
  });
});

describe("draftToForm", () => {
  it("starts the form from the draft and keeps each Ingredient's source line", () => {
    const { input, lines } = draftToForm(draft);
    expect(recipeInputSchema.safeParse(input).success).toBe(true);
    expect(input.ingredientGroups[0]?.ingredients.map((i) => [i.key, i.productId])).toEqual([
      ["i1", "00000000-0000-4000-8000-000000000001"],
      ["i2", null],
    ]);
    expect(input.steps[0]?.ingredientKeys).toEqual(["i1"]);
    expect(lines).toEqual({ i1: "200 g macaroni", i2: "2 g xqzvwk" });
  });

  it("gives an empty Ingredient and Step to fill in when the page had none", () => {
    const { input } = draftToForm({ ...draft, servings: null, ingredientGroups: [], steps: [] });
    expect(input.servings).toBe(1);
    expect(input.ingredientGroups).toHaveLength(1);
    expect(input.ingredientGroups[0]?.ingredients).toHaveLength(1);
    expect(input.steps).toHaveLength(1);
  });
});

describe("importJobFailureKey", () => {
  it("explains why an AI Import job failed", () => {
    expect(importJobFailureKey("no_recipe")).toBe("import.ai.noRecipe");
    expect(importJobFailureKey("quota_exceeded")).toBe("ai.quotaReached");
    expect(importJobFailureKey("ai_unavailable")).toBe("ai.unavailable");
    expect(importJobFailureKey("failed")).toBe("import.ai.failed");
    expect(importJobFailureKey(null)).toBe("import.ai.failed");
  });

  it("explains why a video import failed", () => {
    expect(importJobFailureKey("video_unavailable", "video")).toBe("import.ai.videoUnavailable");
    expect(importJobFailureKey("no_recipe", "video")).toBe("import.ai.noRecipeVideo");
    expect(importJobFailureKey("video_too_long", "video")).toBe("import.ai.videoTooLong");
  });
});

describe("pasteTextFallback", () => {
  const failedVideo = {
    kind: "video" as const,
    sourceUrl: "https://www.instagram.com/reel/abc/",
    status: "failed" as const,
  };

  it("offers pasting the description when a video import fails", () => {
    for (const error of ["video_unavailable", "video_too_long", "no_recipe", "failed"] as const) {
      expect(pasteTextFallback({ ...failedVideo, error })).toEqual({
        url: "https://www.instagram.com/reel/abc/",
        from: "video",
      });
    }
  });

  it("offers nothing for a Quota, the AI Budget, text imports or unfinished jobs", () => {
    expect(pasteTextFallback({ ...failedVideo, error: "quota_exceeded" })).toBeNull();
    expect(pasteTextFallback({ ...failedVideo, error: "ai_unavailable" })).toBeNull();
    expect(pasteTextFallback({ ...failedVideo, kind: "text", error: "no_recipe" })).toBeNull();
    expect(pasteTextFallback({ ...failedVideo, status: "processing", error: null })).toBeNull();
  });
});
