import type { RecipeSummary } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { applyFavoriteToggles, type FavoriteToggle } from "./favorite-toggles";

function recipe(id: string): RecipeSummary {
  return {
    id,
    title: `Recipe ${id}`,
    servings: 2,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    photo: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function toggle(id: string, favorite: boolean): FavoriteToggle {
  return { recipe: recipe(id), favorite, changedAt: "2026-12-01T00:00:00.000Z" };
}

const ids = (list: RecipeSummary[] | undefined) => list?.map((r) => r.id);

describe("applyFavoriteToggles", () => {
  it("returns the saved list when nothing is waiting to be sent", () => {
    const saved = [recipe("a"), recipe("b")];
    expect(applyFavoriteToggles(saved, [])).toBe(saved);
  });

  it("puts a new Favorite first and drops a removed one", () => {
    const saved = [recipe("a"), recipe("b")];
    expect(ids(applyFavoriteToggles(saved, [toggle("c", true), toggle("a", false)]))).toEqual([
      "c",
      "b",
    ]);
  });

  it("the latest toggle of a Recipe wins", () => {
    expect(ids(applyFavoriteToggles([], [toggle("a", true), toggle("a", false)]))).toEqual([]);
    expect(
      ids(applyFavoriteToggles([recipe("a")], [toggle("a", false), toggle("a", true)])),
    ).toEqual(["a"]);
  });

  it("adding a Favorite that is already saved doesn't list it twice", () => {
    expect(ids(applyFavoriteToggles([recipe("a"), recipe("b")], [toggle("b", true)]))).toEqual([
      "b",
      "a",
    ]);
  });

  it("works on a list that is not loaded yet", () => {
    expect(ids(applyFavoriteToggles(undefined, [toggle("a", true)]))).toEqual(["a"]);
    expect(applyFavoriteToggles(undefined, [])).toBeUndefined();
  });
});
