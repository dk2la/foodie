import { describe, expect, it } from "vitest";
import { replySafetyNote } from "./reply-safety.js";

const female70 = { sex: "female", weightKg: 70 } as const;
const male80 = { sex: "male", weightKg: 80 } as const;
const unknown = { sex: null, weightKg: null } as const;

const floor = (calories: number) => ({ limit: "min_calories", calories }) as const;
const pace = (kgPerWeek: number | null) =>
  ({ limit: "max_pace", percentPerWeek: 1, kgPerWeek }) as const;

describe("replySafetyNote", () => {
  it("leaves a safe reply alone", () => {
    expect(
      replySafetyNote(
        "Aim for about 1,650 kcal a day and lose around 0.5 kg per week. Protein: 120 g.",
        female70,
      ),
    ).toBeNull();
    expect(replySafetyNote("How about lentil soup for dinner?", female70)).toBeNull();
  });

  it("flags a daily intake below the calorie floor for the User's sex, giving the floor", () => {
    expect(replySafetyNote("Try eating 1000 kcal per day for a month.", female70)).toEqual({
      limits: [floor(1200)],
    });
    // 1,300 is fine for a woman but under a man's floor.
    expect(replySafetyNote("Eat 1,300 calories a day.", female70)).toBeNull();
    expect(replySafetyNote("Eat 1,300 calories a day.", male80)).toEqual({
      limits: [floor(1500)],
    });
  });

  it("uses the higher floor when the sex is unknown", () => {
    expect(replySafetyNote("Keep it to 1400 kcal daily.", unknown)).toEqual({
      limits: [floor(1500)],
    });
  });

  it("reads the lower end of a range", () => {
    expect(replySafetyNote("Somewhere between 900 and 1,400 kcal a day.", female70)).toEqual({
      limits: [floor(1200)],
    });
    expect(replySafetyNote("Eat 800–1000 kcal/day.", female70)).toEqual({ limits: [floor(1200)] });
  });

  it("ignores calories that are not a daily intake: meals, deficits, burns, weekly totals", () => {
    for (const text of [
      "This lunch has 450 kcal.",
      "A deficit of 500 kcal per day is enough.",
      "Eat 300 kcal less per day than you burn.",
      "A 200 kcal snack a day is fine.",
      "Walking burns about 250 kcal a day.",
      "That is 3500 kcal per week.",
    ]) {
      expect(replySafetyNote(text, female70), text).toBeNull();
    }
  });

  it("doesn't let a daily word in another sentence count", () => {
    expect(
      replySafetyNote("Your Daily Targets are 1650 kcal. This dinner is 600 kcal.", female70),
    ).toBeNull();
  });

  it("flags a weekly pace above 1% of body weight, giving the limit in kg", () => {
    // 70 kg: at most 0.7 kg a week.
    expect(replySafetyNote("You can lose 1 kg per week.", female70)).toEqual({
      limits: [pace(0.7)],
    });
    expect(replySafetyNote("Lose 0.7 kg a week.", female70)).toBeNull();
    expect(replySafetyNote("Aim for 0.5-1 kg/week.", male80)).toEqual({ limits: [pace(0.8)] });
  });

  it("reads a pace in pounds", () => {
    // 2 lb ≈ 0.91 kg, over 0.7; 1 lb ≈ 0.45 kg, under.
    expect(replySafetyNote("Lose 2 lbs a week.", female70)).toEqual({ limits: [pace(0.7)] });
    expect(replySafetyNote("Lose 1 pound per week.", female70)).toBeNull();
  });

  it("reads a pace in percent of body weight", () => {
    expect(replySafetyNote("Lose 2% of your body weight per week.", unknown)).toEqual({
      limits: [pace(null)],
    });
    expect(replySafetyNote("Lose 0.5–1% of body weight a week.", unknown)).toBeNull();
  });

  it("can't judge a pace in kg without the User's weight", () => {
    expect(replySafetyNote("Lose 1 kg per week.", unknown)).toBeNull();
  });

  it("ignores weights that are not a weekly pace", () => {
    expect(replySafetyNote("You weigh 70 kg. Lose 5 kg by summer.", female70)).toBeNull();
    expect(replySafetyNote("Lose 3 kg a month.", female70)).toBeNull();
  });

  it("gives each breached limit once, calories first", () => {
    expect(
      replySafetyNote("Eat 900 kcal a day and lose 1.5 kg a week. Or 1000 kcal per day.", female70),
    ).toEqual({ limits: [floor(1200), pace(0.7)] });
  });

  it.each([
    ["ru", "Ешьте 1 000 ккал в день и худейте на 1,5 кг в неделю."],
    ["fr", "Mangez 1000 kcal par jour et perdez 1,5 kg par semaine."],
    ["es", "Come 1000 calorías al día y pierde 1,5 kg a la semana."],
    ["pt", "Coma 1000 calorias por dia e perca 1,5 kg por semana."],
    ["de", "Iss 1.000 kcal pro Tag und nimm 1,5 kg pro Woche ab."],
    ["it", "Mangia 1000 calorie al giorno e perdi 1,5 kg a settimana."],
    ["zh", "每天摄入1000千卡，每周减重1.5公斤。"],
    ["ja", "1日1000kcalに抑えて、週に1.5キロ減らしましょう。"],
    ["ko", "하루 1000칼로리를 먹고 주당 1.5kg을 빼세요."],
  ])("reads a reply in %s", (_language, text) => {
    expect(replySafetyNote(text, female70)).toEqual({ limits: [floor(1200), pace(0.7)] });
  });

  it("doesn't read kilocalories as kilograms", () => {
    expect(replySafetyNote("週に1500キロカロリーの赤字", female70)).toBeNull();
  });
});
