import { z } from "zod";

// Health Profile: special-category data (GDPR). Stored only after explicit consent,
// deleted when consent is withdrawn, never sent to analytics or crash reports.

/**
 * Version of the consent text the User agrees to. Bump it when the text changes,
 * so the app can ask again; the stored consent records the version agreed to.
 */
export const HEALTH_CONSENT_VERSION = "2026-12-01";

export const SEXES = ["female", "male"] as const;
export type Sex = (typeof SEXES)[number];

/** Activity level, from desk job with no exercise to hard daily training. */
export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "active", "very_active"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

/** GLOSSARY: Goal. */
export const GOALS = ["lose_weight", "maintain", "gain_mass", "just_cook"] as const;
export type Goal = (typeof GOALS)[number];

/** How fast the User wants to reach the Goal; Daily Targets cap it at a safe rate. */
export const PACES = ["slow", "moderate", "fast"] as const;
export type Pace = (typeof PACES)[number];

export const DIET_TYPES = ["omnivore", "pescatarian", "vegetarian", "vegan"] as const;
export type DietType = (typeof DIET_TYPES)[number];

/** Allergies and intolerances. */
export const ALLERGIES = [
  "gluten",
  "lactose",
  "milk",
  "eggs",
  "peanuts",
  "tree_nuts",
  "soy",
  "fish",
  "shellfish",
  "sesame",
] as const;
export type Allergy = (typeof ALLERGIES)[number];

/** GLOSSARY: Red Flag. Age under 18 is a Red Flag too, derived from `age`. */
export const RED_FLAG_CONDITIONS = [
  "pregnancy",
  "diabetes",
  "kidney_disease",
  "eating_disorder",
] as const;
export type RedFlagCondition = (typeof RED_FLAG_CONDITIONS)[number];

export const MAX_DISLIKED_PRODUCTS = 100;

const optionalNumber = (min: number, max: number) => z.number().min(min).max(max).nullable();

/**
 * The Health Profile as the User fills it in. Every field may be left empty (null):
 * the User can skip anything. Disliked Products are given by Product id.
 */
export const healthProfileInput = z.object({
  sex: z.enum(SEXES).nullable(),
  age: z.int().min(13).max(120).nullable(),
  heightCm: optionalNumber(100, 250),
  weightKg: optionalNumber(30, 350),
  activityLevel: z.enum(ACTIVITY_LEVELS).nullable(),
  goal: z.enum(GOALS).nullable(),
  pace: z.enum(PACES).nullable(),
  bodyFatPercent: optionalNumber(3, 70),
  dietType: z.enum(DIET_TYPES).nullable(),
  allergies: z.array(z.enum(ALLERGIES)).max(ALLERGIES.length),
  redFlags: z.array(z.enum(RED_FLAG_CONDITIONS)).max(RED_FLAG_CONDITIONS.length),
  dislikedProductIds: z.array(z.uuid()).max(MAX_DISLIKED_PRODUCTS),
});
export type HealthProfileInput = z.infer<typeof healthProfileInput>;

/** Consent to processing health data, for the consent text the app showed. */
export const healthConsentInput = z.object({ version: z.literal(HEALTH_CONSENT_VERSION) });
