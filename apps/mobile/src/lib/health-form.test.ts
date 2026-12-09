import { describe, expect, it } from "vitest";
import {
  asksForConsentAgain,
  EMPTY_FORM,
  formFromProfile,
  inputFromForm,
  mergeAnswers,
  parseNumber,
} from "./health-form";

describe("parseNumber", () => {
  it.each([
    ["64.5", 64.5],
    ["64,5", 64.5],
    [" 170 ", 170],
    ["", null],
    ["  ", null],
    ["abc", Number.NaN],
    ["12kg", Number.NaN],
  ])("%j -> %s", (text, expected) => {
    expect(parseNumber(text)).toEqual(expected);
  });
});

describe("Health Profile form", () => {
  const profile = {
    consent: { version: "2026-12-01", givenAt: "2026-12-01T10:00:00.000Z" },
    sex: "male" as const,
    age: 41,
    heightCm: 181,
    weightKg: 82.5,
    activityLevel: "light" as const,
    goal: "maintain" as const,
    pace: null,
    bodyFatPercent: null,
    dietType: "omnivore" as const,
    allergies: ["gluten" as const],
    redFlags: ["diabetes" as const],
    dislikedProducts: [{ id: "p1", name: "Celery, raw" }],
    dailyTargets: { status: "red_flags" as const, redFlags: ["diabetes" as const] },
  };

  it("round-trips a stored Health Profile into the same input", () => {
    expect(inputFromForm(formFromProfile(profile))).toEqual({
      ok: true,
      input: {
        sex: "male",
        age: 41,
        heightCm: 181,
        weightKg: 82.5,
        activityLevel: "light",
        goal: "maintain",
        pace: null,
        bodyFatPercent: null,
        dietType: "omnivore",
        allergies: ["gluten"],
        redFlags: ["diabetes"],
        dislikedProductIds: ["p1"],
      },
    });
  });

  it("reports the fields that are not numbers", () => {
    const form = { ...formFromProfile(profile), age: "forty", weightKg: "80,2" };
    expect(inputFromForm(form)).toEqual({ ok: false, invalid: ["age"] });
  });

  it("rounds the age to whole years", () => {
    const form = { ...formFromProfile(profile), age: "41.6" };
    const result = inputFromForm(form);
    expect(result.ok && result.input.age).toBe(42);
  });
});

describe("mergeAnswers", () => {
  const stored = {
    ...EMPTY_FORM,
    sex: "female" as const,
    age: "30",
    goal: "maintain" as const,
    dietType: "vegetarian" as const,
    allergies: ["eggs" as const],
    dislikedProducts: [{ id: "p1", name: "Celery, raw" }],
  };

  it("keeps stored values the answers leave empty", () => {
    expect(mergeAnswers(stored, EMPTY_FORM)).toEqual(stored);
  });

  it("overrides stored values with the answers given", () => {
    const answers = { ...EMPTY_FORM, goal: "lose_weight" as const, allergies: ["soy" as const] };
    expect(mergeAnswers(stored, answers)).toEqual({
      ...stored,
      goal: "lose_weight",
      allergies: ["soy"],
    });
  });

  it("treats blank typed numbers as not answered", () => {
    expect(mergeAnswers(stored, { ...EMPTY_FORM, age: "  ", weightKg: "70" })).toEqual({
      ...stored,
      weightKg: "70",
    });
  });
});

describe("asksForConsentAgain", () => {
  it.each([
    [{ status: 403, code: "consent_outdated" }, true],
    [{ status: 403, code: "consent_required" }, true],
    [{ status: 400, code: "invalid_input" }, false],
    [{ status: 500 }, false],
    [new Error("network"), false],
    [null, false],
  ])("%j -> %s", (error, expected) => {
    expect(asksForConsentAgain(error)).toBe(expected);
  });
});
