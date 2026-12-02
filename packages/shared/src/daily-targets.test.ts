import { describe, expect, it } from "vitest";
import { type DailyTargetsProfile, dailyTargets, redFlags } from "./daily-targets.js";

/** A healthy adult with everything filled in; each case overrides what it tests. */
const base: DailyTargetsProfile = {
  sex: "male",
  age: 30,
  heightCm: 180,
  weightKg: 80,
  activityLevel: "sedentary",
  goal: "maintain",
  pace: null,
  bodyFatPercent: null,
  redFlags: [],
};

describe("redFlags", () => {
  it.each([
    ["none for a healthy adult", {}, []],
    ["pregnancy", { redFlags: ["pregnancy"] }, ["pregnancy"]],
    [
      "every stored condition",
      { redFlags: ["pregnancy", "diabetes", "kidney_disease", "eating_disorder"] },
      ["pregnancy", "diabetes", "kidney_disease", "eating_disorder"],
    ],
    ["under 18, derived from age", { age: 17 }, ["under_18"]],
    ["18 is an adult", { age: 18 }, []],
    ["under 18 with a condition", { age: 16, redFlags: ["diabetes"] }, ["diabetes", "under_18"]],
    ["unknown age is not a Red Flag by itself", { age: null }, []],
  ] as const)("%s", (_, override, expected) => {
    expect(redFlags({ ...base, ...override })).toEqual(expected);
  });
});

/** The computed energy of a profile that has Daily Targets. */
function energy(profile: DailyTargetsProfile) {
  const result = dailyTargets(profile);
  if (result.status !== "ok") throw new Error(`expected Daily Targets, got ${result.status}`);
  return result;
}

describe("dailyTargets: BMR and TDEE", () => {
  // Expected values worked by hand from the published equations:
  // Mifflin–St Jeor: 10·kg + 6.25·cm − 5·age + 5 (men) / − 161 (women);
  // Katch–McArdle: 370 + 21.6·lean mass kg; TDEE = BMR × activity factor.
  it.each([
    // 800 + 1125 − 150 + 5 = 1780; × 1.2 = 2136
    ["man, Mifflin–St Jeor, sedentary", {}, "mifflin_st_jeor", 1780, 2136],
    // 600 + 1031.25 − 125 − 161 = 1345.25; × 1.55 = 2085.1
    [
      "woman, Mifflin–St Jeor, moderate",
      { sex: "female", weightKg: 60, heightCm: 165, age: 25, activityLevel: "moderate" },
      "mifflin_st_jeor",
      1345,
      2085,
    ],
    // 700 + 1062.5 − 200 − 161 = 1401.5; × 1.375 = 1927.06
    [
      "woman, Mifflin–St Jeor, light",
      { sex: "female", weightKg: 70, heightCm: 170, age: 40, activityLevel: "light" },
      "mifflin_st_jeor",
      1402,
      1927,
    ],
    // lean mass 80 × 0.85 = 68 kg; 370 + 1468.8 = 1838.8; × 1.725 = 3171.93
    [
      "man, Katch–McArdle with body fat, active",
      { bodyFatPercent: 15, activityLevel: "active" },
      "katch_mcardle",
      1839,
      3172,
    ],
    // 900 + 1112.5 − 250 + 5 = 1767.5; × 1.9 = 3358.25
    [
      "man, Mifflin–St Jeor, very active",
      { weightKg: 90, heightCm: 178, age: 50, activityLevel: "very_active" },
      "mifflin_st_jeor",
      1768,
      3358,
    ],
  ] as const)("%s", (_, override, formula, bmr, tdee) => {
    const result = energy({ ...base, ...override });
    expect(result.formula).toBe(formula);
    expect(result.bmr).toBe(bmr);
    expect(result.tdee).toBe(tdee);
  });

  it("maintaining eats the TDEE", () => {
    expect(energy(base).targets.calories).toBe(2136);
    expect(energy(base).weeklyChangeKg).toBe(0);
  });
});

describe("dailyTargets: Goal, pace and safe limits", () => {
  // Pace: losing 0.25 / 0.5 / 0.75 kg a week, gaining 0.1 / 0.25 / 0.5 kg a week;
  // 1 kg of body weight ≈ 7700 kcal, so 1 kg/week = 1100 kcal/day.
  it.each([
    // 2136 − 0.5 × 1100
    ["man losing at a moderate pace", { goal: "lose_weight", pace: "moderate" }, 1586, -0.5, []],
    ["no pace chosen means moderate", { goal: "lose_weight", pace: null }, 1586, -0.5, []],
    // 2136 − 275
    ["man losing slowly", { goal: "lose_weight", pace: "slow" }, 1861, -0.25, []],
    // 2136 − 825 = 1311 is under the 1500 kcal floor for men; 1500 → (1500 − 2136) / 1100
    [
      "man losing fast hits the minimum calories",
      { goal: "lose_weight", pace: "fast" },
      1500,
      -0.58,
      ["min_calories"],
    ],
    // 0.75 kg is over 1% of 60 kg; 2085.1 − 0.6 × 1100 = 1425.1
    [
      "woman losing fast is capped at 1% of body weight a week",
      {
        sex: "female",
        weightKg: 60,
        heightCm: 165,
        age: 25,
        activityLevel: "moderate",
        goal: "lose_weight",
        pace: "fast",
      },
      1425,
      -0.6,
      ["max_pace"],
    ],
    // TDEE 1209.3 − 275 = 934.3 is under the 1200 kcal floor for women
    [
      "small woman losing slowly hits the minimum calories",
      { sex: "female", weightKg: 50, heightCm: 155, age: 60, goal: "lose_weight", pace: "slow" },
      1200,
      -0.01,
      ["min_calories"],
    ],
    // 2136 + 0.25 × 1100
    ["man gaining at a moderate pace", { goal: "gain_mass", pace: "moderate" }, 2411, 0.25, []],
    // TDEE 1366.8; 0.5 kg is over 1% of 45 kg, + 0.45 × 1100 = 1861.8
    [
      "light woman gaining fast is capped at 1% of body weight a week",
      { sex: "female", weightKg: 45, heightCm: 160, goal: "gain_mass", pace: "fast" },
      1862,
      0.45,
      ["max_pace"],
    ],
    // TDEE 876.5 × 1.2 = 1051.8 is under the floor even to maintain
    [
      "never below the minimum, even when maintaining",
      { sex: "female", weightKg: 45, heightCm: 150, age: 70 },
      1200,
      0.13,
      ["min_calories"],
    ],
  ] as const)("%s", (_, override, calories, weeklyChangeKg, limits) => {
    const result = energy({ ...base, ...override });
    expect(result.targets.calories).toBe(calories);
    expect(result.weeklyChangeKg).toBe(weeklyChangeKg);
    expect(result.limitsApplied).toEqual(limits);
  });
});

describe("dailyTargets: macronutrients", () => {
  // Protein per kg of body weight (capped at the weight for BMI 25): 1.8 losing, 1.2 maintaining,
  // 2.0 gaining. Fat 25% of calories. Carbohydrates the rest. 4 / 9 / 4 kcal per gram.
  it.each([
    // P 96 g (384 kcal), F 534 kcal, C (2136 − 384 − 534) / 4 = 304.5
    ["maintaining", {}, { calories: 2136, protein: 96, fat: 59, carbs: 305 }],
    // P 144 g (576 kcal), F 396.5 kcal, C 613.5 / 4
    [
      "losing",
      { goal: "lose_weight", pace: "moderate" },
      { calories: 1586, protein: 144, fat: 44, carbs: 153 },
    ],
    // P 160 g (640 kcal), F 602.75 kcal, C 1168.25 / 4
    [
      "gaining",
      { goal: "gain_mass", pace: "moderate" },
      { calories: 2411, protein: 160, fat: 67, carbs: 292 },
    ],
    // 1.2 × (25 × 1.8²) = 97.2 g, not 1.2 × 120 kg
    ["protein by the weight for BMI 25 when heavier", { weightKg: 120, age: 40 }, { protein: 97 }],
  ] as const)("%s", (_, override, expected) => {
    expect(energy({ ...base, ...override }).targets).toMatchObject(expected);
  });
});

describe("dailyTargets: when there are none", () => {
  it("a Red Flag means no Daily Targets", () => {
    expect(dailyTargets({ ...base, age: 16, redFlags: ["eating_disorder"] })).toEqual({
      status: "red_flags",
      redFlags: ["eating_disorder", "under_18"],
    });
  });

  it("Red Flags come first, even in an incomplete Health Profile", () => {
    expect(dailyTargets({ ...base, weightKg: null, redFlags: ["pregnancy"] }).status).toBe(
      "red_flags",
    );
  });

  it("just cooking needs no Daily Targets", () => {
    expect(dailyTargets({ ...base, goal: "just_cook", weightKg: null })).toEqual({
      status: "just_cook",
    });
  });

  it("names the missing fields", () => {
    expect(
      dailyTargets({
        ...base,
        sex: null,
        age: null,
        heightCm: null,
        weightKg: null,
        activityLevel: null,
        goal: null,
      }),
    ).toEqual({
      status: "incomplete",
      missing: ["sex", "age", "heightCm", "weightKg", "activityLevel", "goal"],
    });
  });

  it("height is not needed when body fat is known", () => {
    expect(dailyTargets({ ...base, heightCm: null, bodyFatPercent: 20 }).status).toBe("ok");
  });
});
