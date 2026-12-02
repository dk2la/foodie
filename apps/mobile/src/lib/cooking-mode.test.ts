import { describe, expect, it } from "vitest";
import { servingsFromParam } from "./cooking-mode";

describe("servingsFromParam", () => {
  it("starts with the Servings chosen on the card", () => {
    expect(servingsFromParam("6", 2)).toBe(6);
  });

  it("falls back to the Recipe's Servings when none or garbage was passed", () => {
    expect(servingsFromParam(undefined, 4)).toBe(4);
    expect(servingsFromParam("abc", 4)).toBe(4);
    expect(servingsFromParam("", 4)).toBe(4);
  });

  it("keeps the value within the allowed range", () => {
    expect(servingsFromParam("0", 4)).toBe(1);
    expect(servingsFromParam("2.6", 4)).toBe(3);
    expect(servingsFromParam("100000", 4)).toBe(100);
  });
});
