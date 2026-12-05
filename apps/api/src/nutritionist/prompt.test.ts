import { dailyTargets } from "@foodie/shared";
import { describe, expect, it } from "vitest";
import {
  type NutritionistContext,
  nutritionistRedFlags,
  nutritionistSystemPrompt,
} from "./prompt.js";

const profile = {
  sex: "female" as const,
  age: 34,
  heightCm: 168,
  weightKg: 70,
  activityLevel: "moderate" as const,
  goal: "lose_weight" as const,
  pace: "moderate" as const,
  bodyFatPercent: null,
  redFlags: [],
};

function contextWith(overrides: Partial<NutritionistContext> = {}): NutritionistContext {
  return {
    language: "en",
    today: "2026-12-02",
    health: {
      ...profile,
      dietType: "vegetarian",
      allergies: ["peanuts"],
      dislikedProducts: ["Mushrooms"],
      dailyTargets: dailyTargets(profile),
    },
    recipes: {
      total: 1,
      shown: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          title: "Lentil soup",
          servings: 4,
          totalMinutes: 40,
          perServing: { calories: 312.4, protein: 18.6, fat: 7.2, carbs: 44.9 },
          uncounted: 1,
        },
      ],
    },
    mealSlots: [{ id: "00000000-0000-4000-8000-0000000000d1", name: "dinner" }],
    mealPlan: [
      {
        date: "2026-12-02",
        meals: [
          {
            id: "00000000-0000-4000-8000-0000000000a1",
            slot: "dinner",
            title: "Lentil soup",
            servings: 2,
          },
        ],
        total: { calories: 624.8, protein: 37.2, fat: 14.4, carbs: 89.8 },
        uncounted: 1,
      },
    ],
    ...overrides,
  };
}

describe("nutritionistSystemPrompt", () => {
  it("defaults replies to the UI language", () => {
    expect(nutritionistSystemPrompt(contextWith({ language: "ru" }))).toContain("in Russian");
    expect(nutritionistSystemPrompt(contextWith({ language: null }))).not.toContain("if unclear");
  });

  it("gives the Health Profile, Goal and the Daily Targets computed by code", () => {
    const prompt = nutritionistSystemPrompt(contextWith());
    expect(prompt).toContain("Sex: female");
    expect(prompt).toContain("Age: 34");
    expect(prompt).toContain("Goal: lose weight (pace: moderate)");
    // dailyTargets() for this profile: 1649 kcal, P 126 g, F 46 g, C 183 g, -0.5 kg/week.
    expect(prompt).toContain("Daily Targets: 1649 kcal, protein 126 g, fat 46 g, carbs 183 g");
    expect(prompt).toContain("-0.5 kg a week");
    expect(prompt).toMatch(/never calculate, estimate or invent/i);
  });

  it("includes the diet, allergies and disliked Products", () => {
    const prompt = nutritionistSystemPrompt(contextWith());
    expect(prompt).toContain("Diet: vegetarian");
    expect(prompt).toContain("Allergies and intolerances: peanuts");
    expect(prompt).toContain("Disliked Products: Mushrooms");
  });

  it("summarizes the Household's recipes and Meal Plan with rounded Nutrition", () => {
    const prompt = nutritionistSystemPrompt(contextWith());
    expect(prompt).toContain(
      "- Lentil soup: 4 servings, 40 min; per serving 312 kcal, protein 19 g, fat 7 g, carbs 45 g (1 ingredient not counted)",
    );
    expect(prompt).toContain("2026-12-02 (today):");
    expect(prompt).toContain("dinner: Lentil soup × 2 servings");
    expect(prompt).toContain("total 625 kcal, protein 37 g, fat 14 g, carbs 90 g");
    // 625 of 1649 kcal: clearly under, as targetProgress says.
    expect(prompt).toContain("under the Daily Targets");
  });

  it("says when there is no Health Profile and sends no health data", () => {
    const prompt = nutritionistSystemPrompt(contextWith({ health: null }));
    expect(prompt).toContain("has not shared a Health Profile");
    expect(prompt).not.toContain("Daily Targets:");
    expect(prompt).not.toContain("Sex:");
  });

  it("says when there are no recipes or Planned Meals", () => {
    const prompt = nutritionistSystemPrompt(
      contextWith({ recipes: { total: 0, shown: [] }, mealPlan: [] }),
    );
    expect(prompt).toContain("no Personal Recipes yet");
    expect(prompt).toContain("nothing planned");
  });

  it("gives the ids tools take: Recipes, Meal Slots and Planned Meals", () => {
    const prompt = nutritionistSystemPrompt(contextWith());
    expect(prompt).toContain("[Recipe id 00000000-0000-4000-8000-000000000001]");
    expect(prompt).toContain(
      "Meal Slots: dinner [Meal Slot id 00000000-0000-4000-8000-0000000000d1]",
    );
    expect(prompt).toContain(
      "dinner: Lentil soup × 2 servings [Planned Meal id 00000000-0000-4000-8000-0000000000a1]",
    );
  });

  it("with a Red Flag, sends no Daily Targets and tells the model to refer to a doctor", () => {
    const flagged = { ...profile, redFlags: ["pregnancy" as const] };
    const context = contextWith({
      health: {
        ...flagged,
        dietType: null,
        allergies: [],
        dislikedProducts: [],
        dailyTargets: dailyTargets(flagged),
      },
    });
    const prompt = nutritionistSystemPrompt(context);
    expect(prompt).toContain("Red Flags: pregnancy or breastfeeding");
    expect(prompt).not.toContain("Daily Targets:");
    expect(prompt).toMatch(/do not build a meal plan or diet/i);
    expect(prompt).toMatch(/doctor or a registered dietitian/);
  });
});

describe("nutritionistRedFlags", () => {
  it("finds the stored conditions and age under 18", () => {
    const teen = { ...profile, age: 16 };
    expect(
      nutritionistRedFlags(
        contextWith({
          health: {
            ...teen,
            dietType: null,
            allergies: [],
            dislikedProducts: [],
            dailyTargets: dailyTargets(teen),
          },
        }),
      ),
    ).toEqual(["under_18"]);
    expect(nutritionistRedFlags(contextWith())).toEqual([]);
  });

  it("finds none without a Health Profile", () => {
    expect(nutritionistRedFlags(contextWith({ health: null }))).toEqual([]);
  });
});
