import { describe, expect, it } from "vitest";
import { routeFromNotification } from "./push-notifications";

describe("routeFromNotification", () => {
  it("opens the Import Draft of a ready import", () => {
    const url = "/imports/drafts/0b7e8f2a-3c1d-4e5f-9a6b-7c8d9e0f1a2b";
    expect(routeFromNotification({ url })).toBe(url);
  });

  it("opens Recipes for a failed import", () => {
    expect(routeFromNotification({ url: "/recipes" })).toBe("/recipes");
  });

  it("opens the Meal Plan or the Shopping List for a Meal Plan reminder", () => {
    expect(routeFromNotification({ url: "/plan" })).toBe("/plan");
    expect(routeFromNotification({ url: "/shopping" })).toBe("/shopping");
  });

  it("opens nothing for other payloads", () => {
    expect(routeFromNotification({})).toBeNull();
    expect(routeFromNotification(null)).toBeNull();
    expect(routeFromNotification({ url: "https://example.com" })).toBeNull();
    expect(routeFromNotification({ url: "/imports/drafts/../../settings" })).toBeNull();
  });
});
