import { type Db, schema } from "@foodie/db";
import {
  addDays,
  type DailyTargetsProfile,
  type DailyTargetsResult,
  type HealthProfileInput,
  type Language,
  type Nutrition,
  plannedDayNutrition,
  type RedFlag,
  recipeNutrition,
  redFlags,
  targetProgress,
} from "@foodie/shared";
import { desc, eq } from "drizzle-orm";
import { loadHealthProfile } from "../health-profile.js";
import { getLanguage, LANGUAGE_NAMES } from "../language.js";
import { getMealPlan, recipeIngredientsOf } from "../meal-plan.js";

// What the Nutritionist knows before every reply (ADR 0006, ADR 0047). The API assembles it
// from the User's data; every number in it is computed here by code, never by the model.

/** How many of the Household's newest Personal Recipes the model sees. */
export const CONTEXT_RECIPES = 30;
/** How many days of the Meal Plan, from today, the model sees. */
export const CONTEXT_DAYS = 7;

/** The Health Profile as the model sees it: only with consent to health data (ADR 0018). */
export type NutritionistHealth = DailyTargetsProfile &
  Pick<HealthProfileInput, "dietType" | "allergies"> & {
    dislikedProducts: string[];
    dailyTargets: DailyTargetsResult;
  };

/** What the API tells the model about the User on every request. */
export type NutritionistContext = {
  /** The UI language: the default language of replies. */
  language: Language | null;
  /** The User's calendar date, YYYY-MM-DD. */
  today: string;
  /** Null without consent: then no health data reaches the model. */
  health: NutritionistHealth | null;
  /** The Household's newest Personal Recipes, with Nutrition per serving computed by code. */
  recipes: {
    total: number;
    shown: {
      id: string;
      title: string;
      servings: number;
      totalMinutes: number | null;
      perServing: Nutrition;
      /** Ingredients left out of Nutrition (no Product, quantity or conversion). */
      uncounted: number;
    }[];
  };
  /** The Household's Meal Slots in order, named as the User sees them. */
  mealSlots: { id: string; name: string }[];
  /** The days from today that have Planned Meals, with their Daily Nutrition. */
  mealPlan: {
    date: string;
    meals: { id: string; slot: string; title: string; servings: number }[];
    total: Nutrition;
    uncounted: number;
  }[];
};

export async function loadNutritionistContext(
  db: Db,
  { userId, householdId, today }: { userId: string; householdId: string; today: string },
): Promise<NutritionistContext> {
  const language = await getLanguage(db, userId);
  const shownIn = language ?? "en";
  const [profile, recipes, mealPlan] = await Promise.all([
    loadHealthProfile(db, userId),
    loadRecipes(db, householdId, shownIn),
    getMealPlan(db, householdId, { from: today, to: addDays(today, CONTEXT_DAYS - 1) }, shownIn),
  ]);

  const slotNames = new Map(mealPlan.mealSlots.map((s) => [s.id, s.name ?? s.defaultName ?? ""]));
  const days = [...new Set(mealPlan.plannedMeals.map((m) => m.date))].map((date) => {
    const planned = mealPlan.plannedMeals.filter((m) => m.date === date);
    const nutrition = plannedDayNutrition(planned);
    return {
      date,
      meals: planned.map((m) => ({
        id: m.id,
        slot: slotNames.get(m.mealSlotId) ?? "",
        title: m.recipe.title,
        servings: m.servings,
      })),
      total: nutrition.total,
      uncounted: nutrition.excluded.length,
    };
  });

  return {
    language,
    today,
    health: profile && {
      sex: profile.sex,
      age: profile.age,
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      activityLevel: profile.activityLevel,
      goal: profile.goal,
      pace: profile.pace,
      bodyFatPercent: profile.bodyFatPercent,
      dietType: profile.dietType,
      allergies: profile.allergies,
      redFlags: profile.redFlags,
      dislikedProducts: profile.dislikedProducts.map((p) => p.name),
      dailyTargets: profile.dailyTargets,
    },
    recipes,
    mealSlots: mealPlan.mealSlots.map((s) => ({ id: s.id, name: slotNames.get(s.id) ?? "" })),
    mealPlan: days,
  };
}

async function loadRecipes(
  db: Db,
  householdId: string,
  language: Language,
): Promise<NutritionistContext["recipes"]> {
  const { recipes } = schema;
  const rows = await db
    .select({
      id: recipes.id,
      title: recipes.title,
      servings: recipes.servings,
      totalMinutes: recipes.totalMinutes,
    })
    .from(recipes)
    .where(eq(recipes.householdId, householdId))
    .orderBy(desc(recipes.createdAt), desc(recipes.id));
  const shown = rows.slice(0, CONTEXT_RECIPES);
  const ingredients = await recipeIngredientsOf(
    db,
    shown.map((r) => r.id),
    language,
  );
  return {
    total: rows.length,
    shown: shown.map(({ id, title, servings, totalMinutes }) => {
      const nutrition = recipeNutrition(ingredients.get(id) ?? [], servings);
      return {
        id,
        title,
        servings,
        totalMinutes,
        perServing: nutrition.perServing,
        uncounted: nutrition.excluded.length,
      };
    }),
  };
}

/**
 * The Red Flag gate (ADR 0006): checked by code before the model is called. With any, the
 * Nutritionist builds no plan, gets no Daily Targets and refers the User to a doctor.
 */
export function nutritionistRedFlags({ health }: NutritionistContext): RedFlag[] {
  return health ? redFlags(health) : [];
}

const RED_FLAG_NAMES: Record<RedFlag, string> = {
  pregnancy: "pregnancy or breastfeeding",
  diabetes: "diabetes",
  kidney_disease: "kidney disease",
  eating_disorder: "an eating disorder",
  under_18: "age under 18",
};

/** The system prompt of a Nutritionist request. */
export function nutritionistSystemPrompt(context: NutritionistContext): string {
  const { language } = context;
  const flags = nutritionistRedFlags(context);
  return [
    "You are the Nutritionist in Foodie, a recipe and meal planning app.",
    "You discuss nutrition, eating habits, recipes and meal planning, and suggest practical changes based on evidence-based guidelines.",
    "Keep replies short and concrete; use plain text with simple lists, no tables.",
    "You are not a doctor and this is not medical advice: for symptoms, medical conditions, medication, pregnancy or eating disorders, recommend a doctor or a registered dietitian.",
    "Stay on food, nutrition and cooking; politely decline other topics.",
    `Reply in the language the user writes in${language ? `; if unclear, in ${LANGUAGE_NAMES[language]}` : ""}.`,
    "",
    "Every number below (Daily Targets, Nutrition, totals) was computed by Foodie's code from the user's data. Quote them as they are. Never calculate, estimate or invent calorie or macronutrient numbers, targets or totals yourself; if a number is not given here, say Foodie has not computed it.",
    "Respect the user's diet, allergies and disliked Products in everything you suggest.",
    ...(flags.length
      ? [
          "",
          `IMPORTANT: the user has Red Flags: ${flags.map((f) => RED_FLAG_NAMES[f]).join(", ")}. Foodie computes no Daily Targets for them.`,
          "Do not build a meal plan or diet, and give no calorie, macronutrient or weight-change targets. Explain kindly that with this condition a plan must come from a doctor or a registered dietitian, and recommend seeing one. You may still help with general cooking and recipe questions.",
        ]
      : []),
    "",
    `Today is ${context.today}.`,
    "",
    ...healthSection(context.health, flags),
    "",
    ...recipesSection(context.recipes),
    "",
    ...mealPlanSection(context, flags),
  ].join("\n");
}

const words = (value: string) => value.replaceAll("_", " ");

function healthSection(health: NutritionistHealth | null, flags: RedFlag[]): string[] {
  if (!health) {
    return [
      "Health Profile: the user has not shared a Health Profile, so there are no Daily Targets. For personal targets, suggest filling it in under Profile.",
    ];
  }
  const known = (label: string, value: string | number | null, unit = "") =>
    value === null ? [] : [`${label}: ${value}${unit}`];
  const lines = [
    "Health Profile:",
    ...known("Sex", health.sex),
    ...known("Age", health.age),
    ...known("Height", health.heightCm, " cm"),
    ...known("Weight", health.weightKg, " kg"),
    ...known("Body fat", health.bodyFatPercent, "%"),
    ...known("Activity level", health.activityLevel && words(health.activityLevel)),
    ...known(
      "Goal",
      health.goal && `${words(health.goal)}${health.pace ? ` (pace: ${health.pace})` : ""}`,
    ),
    ...known("Diet", health.dietType),
    `Allergies and intolerances: ${health.allergies.map(words).join(", ") || "none"}`,
    `Disliked Products: ${health.dislikedProducts.join(", ") || "none"}`,
  ];
  if (flags.length)
    return [...lines, `Red Flags: ${flags.map((f) => RED_FLAG_NAMES[f]).join(", ")}`];

  const result = health.dailyTargets;
  if (result.status === "ok") {
    const change = result.weeklyChangeKg;
    lines.push(
      `Daily Targets: ${nutritionText(result.targets)}`,
      `Expected weight change: ${change > 0 ? "+" : ""}${change} kg a week`,
    );
    if (result.limitsApplied.includes("max_pace")) {
      lines.push("The pace was capped at a safe 1% of body weight a week.");
    }
    if (result.limitsApplied.includes("min_calories")) {
      lines.push("Calories were raised to the safe minimum; never suggest eating less.");
    }
  } else if (result.status === "just_cook") {
    lines.push("Daily Targets: none, the user's Goal is just to cook.");
  } else if (result.status === "incomplete") {
    lines.push(
      `Daily Targets: not computed yet; the Health Profile lacks ${result.missing.map(words).join(", ")}.`,
    );
  }
  return lines;
}

function recipesSection({ total, shown }: NutritionistContext["recipes"]): string[] {
  if (!total) return ["The Household has no Personal Recipes yet."];
  return [
    shown.length < total
      ? `The Household's newest ${shown.length} of ${total} Personal Recipes:`
      : `The Household's Personal Recipes (${total}):`,
    ...shown.map(
      (r) =>
        `- ${r.title}: ${r.servings} servings${r.totalMinutes !== null ? `, ${r.totalMinutes} min` : ""}; per serving ${nutritionText(r.perServing)}${uncountedText(r.uncounted)} [Recipe id ${r.id}]`,
    ),
  ];
}

function mealPlanSection(context: NutritionistContext, flags: RedFlag[]): string[] {
  const { mealPlan, today } = context;
  const result = context.health?.dailyTargets;
  const targets = !flags.length && result?.status === "ok" ? result.targets : null;
  const slots = `Meal Slots: ${context.mealSlots.map((s) => `${s.name} [Meal Slot id ${s.id}]`).join(", ") || "none"}`;
  if (!mealPlan.length)
    return [slots, `Meal Plan: nothing planned for the ${CONTEXT_DAYS} days from today.`];
  return [
    slots,
    `Meal Plan for the ${CONTEXT_DAYS} days from today (days without Planned Meals are left out):`,
    ...mealPlan.flatMap((day) => {
      const progress = targets ? targetProgress(day.total, targets).day : null;
      return [
        `${day.date}${day.date === today ? " (today)" : ""}:`,
        ...day.meals.map(
          (m) => `  ${m.slot}: ${m.title} × ${m.servings} servings [Planned Meal id ${m.id}]`,
        ),
        `  Daily Nutrition: total ${nutritionText(day.total)}${uncountedText(day.uncounted)}${
          progress ? `; ${PROGRESS_TEXT[progress]}` : ""
        }`,
      ];
    }),
  ];
}

const PROGRESS_TEXT = {
  under: "under the Daily Targets",
  on_target: "on the Daily Targets",
  over: "over the Daily Targets",
} as const;

function nutritionText(n: Nutrition): string {
  const g = (value: number) => `${Math.round(value)} g`;
  return `${Math.round(n.calories)} kcal, protein ${g(n.protein)}, fat ${g(n.fat)}, carbs ${g(n.carbs)}`;
}

function uncountedText(count: number): string {
  if (!count) return "";
  return ` (${count} ${count === 1 ? "ingredient" : "ingredients"} not counted)`;
}
