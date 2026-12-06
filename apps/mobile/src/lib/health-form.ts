import type { HealthProfile } from "@foodie/api";
import type { HealthProfileInput } from "@foodie/shared";

/** The Health Profile form: numbers are kept as typed text until saving. */
export type HealthForm = Omit<
  HealthProfileInput,
  "age" | "heightCm" | "weightKg" | "bodyFatPercent" | "dislikedProductIds"
> & {
  age: string;
  heightCm: string;
  weightKg: string;
  bodyFatPercent: string;
  dislikedProducts: { id: string; name: string }[];
};

const NUMBER_FIELDS = ["age", "heightCm", "weightKg", "bodyFatPercent"] as const;
type NumberField = (typeof NUMBER_FIELDS)[number];

/** Parses a typed number, accepting a decimal comma. Empty text is null, anything else NaN. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  if (!trimmed) return null;
  return /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function formFromProfile(profile: HealthProfile): HealthForm {
  const text = (n: number | null) => (n === null ? "" : String(n));
  return {
    sex: profile.sex,
    age: text(profile.age),
    heightCm: text(profile.heightCm),
    weightKg: text(profile.weightKg),
    activityLevel: profile.activityLevel,
    goal: profile.goal,
    pace: profile.pace,
    bodyFatPercent: text(profile.bodyFatPercent),
    dietType: profile.dietType,
    allergies: profile.allergies,
    redFlags: profile.redFlags,
    dislikedProducts: profile.dislikedProducts,
  };
}

/** The API input for a filled form, or the number fields that could not be read. */
export function inputFromForm(
  form: HealthForm,
): { ok: true; input: HealthProfileInput } | { ok: false; invalid: NumberField[] } {
  const numbers = Object.fromEntries(NUMBER_FIELDS.map((f) => [f, parseNumber(form[f])])) as Record<
    NumberField,
    number | null
  >;
  const invalid = NUMBER_FIELDS.filter((f) => Number.isNaN(numbers[f]));
  if (invalid.length) return { ok: false, invalid };

  const { dislikedProducts, ...rest } = form;
  return {
    ok: true,
    input: {
      ...rest,
      ...numbers,
      age: numbers.age === null ? null : Math.round(numbers.age),
      dislikedProductIds: dislikedProducts.map((p) => p.id),
    },
  };
}

/** A form with nothing filled in. */
export const EMPTY_FORM: HealthForm = {
  sex: null,
  age: "",
  heightCm: "",
  weightKg: "",
  activityLevel: null,
  goal: null,
  pace: null,
  bodyFatPercent: "",
  dietType: null,
  allergies: [],
  redFlags: [],
  dislikedProducts: [],
};

const answered = (value: unknown) =>
  value !== null &&
  !(typeof value === "string" && !value.trim()) &&
  !(Array.isArray(value) && !value.length);

/** The stored form with every field the answers fill in (onboarding) taking their value. */
export function mergeAnswers(stored: HealthForm, answers: HealthForm): HealthForm {
  const given = Object.entries(answers).filter(([, value]) => answered(value));
  return { ...stored, ...Object.fromEntries(given) };
}

/**
 * True when the API refused a save because the stored consent is outdated or gone (ADR 0018):
 * the app then shows the consent again instead of a save error.
 */
export function asksForConsentAgain(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 && (code === "consent_outdated" || code === "consent_required");
}
