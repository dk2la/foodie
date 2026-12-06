import type {
  ActivityLevel,
  Goal,
  HealthProfileInput,
  Pace,
  RedFlagCondition,
  Sex,
} from "./health.js";

// ADR 0006: Daily Targets, safe limits and Red Flags are computed here, by code, never by a model.

/** The Health Profile fields Daily Targets are computed from. */
export type DailyTargetsProfile = Pick<
  HealthProfileInput,
  "sex" | "age" | "heightCm" | "weightKg" | "activityLevel" | "goal" | "pace" | "bodyFatPercent"
> & { redFlags: readonly RedFlagCondition[] };

/** GLOSSARY: Red Flag. The stored conditions plus age under 18, derived from `age`. */
export type RedFlag = RedFlagCondition | "under_18";

const ADULT_AGE = 18;

/** The Red Flags in a Health Profile; empty when there are none. */
export function redFlags(profile: Pick<DailyTargetsProfile, "age" | "redFlags">): RedFlag[] {
  const flags: RedFlag[] = [...profile.redFlags];
  if (profile.age !== null && profile.age < ADULT_AGE) flags.push("under_18");
  return flags;
}

/**
 * Physical activity factors over BMR (FAO/WHO/UNU 2001 PAL ranges, as tabulated by
 * McArdle, Katch & Katch, Exercise Physiology).
 */
const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/**
 * Body weight change per week (kg) for each pace. Losing 0.25–0.75 kg/week stays within
 * the 0.5–1 kg/week commonly advised (NHS, CDC); gaining is slower, as a lean-mass surplus
 * of ~250–500 kcal/day (ISSN position stand, Jäger et al. 2017).
 */
const PACE_KG_PER_WEEK: Record<"lose_weight" | "gain_mass", Record<Pace, number>> = {
  lose_weight: { slow: 0.25, moderate: 0.5, fast: 0.75 },
  gain_mass: { slow: 0.1, moderate: 0.25, fast: 0.5 },
};
const DEFAULT_PACE: Pace = "moderate";

/** Energy in 1 kg of body weight, ~3500 kcal per lb (Wishnofsky 1958, Am J Clin Nutr 6:542). */
const KCAL_PER_KG = 7700;

/** Safe limit: the pace never exceeds 1% of body weight a week. */
const MAX_WEEKLY_CHANGE_SHARE = 0.01;

/** The safe limit of the pace, in percent of body weight a week. */
export const SAFE_MAX_WEEKLY_CHANGE_PERCENT = MAX_WEEKLY_CHANGE_SHARE * 100;

/** The most body weight, kg, that may be lost or gained in a week. */
export function safeMaximumWeeklyChangeKg(weightKg: number): number {
  return weightKg * MAX_WEEKLY_CHANGE_SHARE;
}

/** Safe limit: calories never go below these without medical supervision (NIH/NHLBI 1998). */
const MIN_CALORIES: Record<Sex, number> = { female: 1200, male: 1500 };

/**
 * The fewest calories a day may have without medical supervision; with the sex unknown, the
 * higher of the two, so the mistake is a day too full rather than too empty.
 */
export function safeMinimumCalories(sex: Sex | null): number {
  return sex ? MIN_CALORIES[sex] : Math.max(...Object.values(MIN_CALORIES));
}

/**
 * Protein, g per kg of body weight: 1.8 in a deficit and 2.0 in a surplus, within the
 * 1.4–2.0 g/kg of the ISSN position stand (Jäger et al. 2017) and the 1.6–2.2 g/kg for
 * muscle gain (Morton et al. 2018, Br J Sports Med 52:376); 1.2 to maintain.
 */
const PROTEIN_G_PER_KG: Record<Exclude<Goal, "just_cook">, number> = {
  lose_weight: 1.8,
  maintain: 1.2,
  gain_mass: 2.0,
};
/** Protein is counted on at most the weight for this BMI, so it stays sane when heavier. */
const PROTEIN_REFERENCE_BMI = 25;
/** Fat share of calories, within the 20–35% AMDR (Institute of Medicine 2005). */
const FAT_SHARE = 0.25;
const KCAL_PER_G = { protein: 4, fat: 9, carbs: 4 };

export type BmrFormula = "mifflin_st_jeor" | "katch_mcardle";

/** A safe limit that changed the Daily Targets; the User is told about it. */
export type SafeLimit = "max_pace" | "min_calories";

/** GLOSSARY: Daily Targets. Calories in kcal, macronutrients in grams. */
export type DailyTargets = { calories: number; protein: number; fat: number; carbs: number };

/** The Health Profile fields Daily Targets cannot be computed without. */
export type DailyTargetsField = "sex" | "age" | "heightCm" | "weightKg" | "activityLevel" | "goal";

export type DailyTargetsResult =
  | {
      status: "ok";
      targets: DailyTargets;
      formula: BmrFormula;
      /** Basal metabolic rate, kcal/day. */
      bmr: number;
      /** Total daily energy expenditure: BMR × activity factor, kcal/day. */
      tdee: number;
      /** Expected change of body weight, kg/week: negative when losing. */
      weeklyChangeKg: number;
      limitsApplied: SafeLimit[];
    }
  /** No Daily Targets: the User is referred to a doctor or dietitian. */
  | { status: "red_flags"; redFlags: RedFlag[] }
  /** The Goal is just to cook: no Daily Targets wanted. */
  | { status: "just_cook" }
  | { status: "incomplete"; missing: DailyTargetsField[] };

/** Daily Targets from a Health Profile and its Goal, within safe limits; none on a Red Flag. */
export function dailyTargets(profile: DailyTargetsProfile): DailyTargetsResult {
  const flags = redFlags(profile);
  if (flags.length) return { status: "red_flags", redFlags: flags };
  if (profile.goal === "just_cook") return { status: "just_cook" };

  const { sex, age, heightCm, weightKg, activityLevel, goal, bodyFatPercent } = profile;
  if (
    sex === null ||
    age === null ||
    weightKg === null ||
    activityLevel === null ||
    goal === null ||
    (heightCm === null && bodyFatPercent === null)
  ) {
    const missing = (["sex", "age", "heightCm", "weightKg", "activityLevel", "goal"] as const)
      .filter((field) => profile[field] === null)
      .filter((field) => field !== "heightCm" || bodyFatPercent === null);
    return { status: "incomplete", missing };
  }

  let bmr: number;
  let formula: BmrFormula;
  if (bodyFatPercent !== null) {
    // Katch–McArdle (McArdle, Katch & Katch, Exercise Physiology): 370 + 21.6 × lean body mass.
    formula = "katch_mcardle";
    bmr = 370 + 21.6 * weightKg * (1 - bodyFatPercent / 100);
  } else {
    // Mifflin–St Jeor (Mifflin et al. 1990, Am J Clin Nutr 51:241–247).
    formula = "mifflin_st_jeor";
    bmr = 10 * weightKg + 6.25 * (heightCm ?? 0) - 5 * age + (sex === "male" ? 5 : -161);
  }
  const tdee = bmr * ACTIVITY_FACTORS[activityLevel];

  const limitsApplied: SafeLimit[] = [];
  let weeklyChange = 0;
  if (goal !== "maintain") {
    const wanted = PACE_KG_PER_WEEK[goal][profile.pace ?? DEFAULT_PACE];
    const max = safeMaximumWeeklyChangeKg(weightKg);
    if (wanted > max) limitsApplied.push("max_pace");
    weeklyChange = Math.min(wanted, max) * (goal === "lose_weight" ? -1 : 1);
  }
  let calories = Math.round(tdee + (weeklyChange * KCAL_PER_KG) / 7);
  if (calories < MIN_CALORIES[sex]) {
    calories = MIN_CALORIES[sex];
    limitsApplied.push("min_calories");
    weeklyChange = ((calories - tdee) * 7) / KCAL_PER_KG;
  }

  const referenceWeight = heightCm
    ? Math.min(weightKg, PROTEIN_REFERENCE_BMI * (heightCm / 100) ** 2)
    : weightKg;
  const protein = PROTEIN_G_PER_KG[goal] * referenceWeight;
  const fatKcal = calories * FAT_SHARE;
  const carbs = Math.max(0, calories - protein * KCAL_PER_G.protein - fatKcal) / KCAL_PER_G.carbs;

  return {
    status: "ok",
    targets: {
      calories,
      protein: Math.round(protein),
      fat: Math.round(fatKcal / KCAL_PER_G.fat),
      carbs: Math.round(carbs),
    },
    formula,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    // `|| 0` turns a rounded -0 into 0.
    weeklyChangeKg: Math.round(weeklyChange * 100) / 100 || 0,
    limitsApplied,
  };
}
