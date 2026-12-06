import { NO_RECIPE_FILTERS } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { EMPTY_FORM } from "./health-form";
import {
  answersKeptOnDevice,
  catalogFiltersFromAnswers,
  parseDeviceAnswers,
  prefillFromDevice,
  serializeDeviceAnswers,
} from "./onboarding-answers";

describe("answersKeptOnDevice", () => {
  it("keeps only the diet and allergies: Goal, pace and measurements are dropped", () => {
    const answers = {
      ...EMPTY_FORM,
      goal: "lose_weight" as const,
      pace: "fast" as const,
      sex: "female" as const,
      age: "30",
      weightKg: "60",
      dietType: "vegan" as const,
      allergies: ["peanuts" as const],
    };
    expect(answersKeptOnDevice(answers)).toEqual({ dietType: "vegan", allergies: ["peanuts"] });
  });

  it("keeps nothing when neither diet nor allergies were answered", () => {
    expect(answersKeptOnDevice({ ...EMPTY_FORM, goal: "maintain" })).toBeNull();
  });

  it("keeps allergies without a diet", () => {
    expect(answersKeptOnDevice({ ...EMPTY_FORM, allergies: ["milk"] })).toEqual({
      dietType: null,
      allergies: ["milk"],
    });
  });
});

describe("device storage format", () => {
  it("round-trips the answers", () => {
    const answers = { dietType: "pescatarian" as const, allergies: ["fish" as const] };
    expect(parseDeviceAnswers(serializeDeviceAnswers(answers))).toEqual(answers);
  });

  it.each([
    ["nothing saved", undefined],
    ["not JSON", "{oops"],
    ["an unknown diet", JSON.stringify({ dietType: "carnivore", allergies: [] })],
    ["an unknown allergy", JSON.stringify({ dietType: null, allergies: ["dust"] })],
  ])("reads %s as no answers", (_, saved) => {
    expect(parseDeviceAnswers(saved)).toBeNull();
  });
});

describe("catalogFiltersFromAnswers", () => {
  it("preselects the diet and allergens as manual filters", () => {
    expect(catalogFiltersFromAnswers({ dietType: "vegetarian", allergies: ["gluten"] })).toEqual({
      ...NO_RECIPE_FILTERS,
      diet: "vegetarian",
      allergens: ["gluten"],
    });
  });

  it("filters nothing for an omnivore or without answers", () => {
    expect(catalogFiltersFromAnswers({ dietType: "omnivore", allergies: [] })).toEqual(
      NO_RECIPE_FILTERS,
    );
    expect(catalogFiltersFromAnswers(null)).toEqual(NO_RECIPE_FILTERS);
  });
});

describe("prefillFromDevice", () => {
  it("starts an empty Health Profile form from the answers", () => {
    expect(prefillFromDevice(EMPTY_FORM, { dietType: "vegan", allergies: ["soy"] })).toEqual({
      ...EMPTY_FORM,
      dietType: "vegan",
      allergies: ["soy"],
    });
  });

  it("never overrides what the Health Profile already holds", () => {
    const stored = { ...EMPTY_FORM, dietType: "omnivore" as const, allergies: ["milk" as const] };
    expect(prefillFromDevice(stored, { dietType: "vegan", allergies: ["soy"] })).toEqual(stored);
  });

  it("leaves the form as it is without answers", () => {
    expect(prefillFromDevice(EMPTY_FORM, null)).toEqual(EMPTY_FORM);
  });
});
