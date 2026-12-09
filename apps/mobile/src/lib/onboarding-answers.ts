import {
  ALLERGIES,
  DIET_TYPES,
  type DietaryRestrictions,
  healthProfileFilters,
  type RecipeFilters,
} from "@foodie/shared";
import { z } from "zod";
import type { HealthForm } from "./health-form";

// Onboarding answers given without health consent (ADR 0070): only the diet and allergies are
// kept, and only on this device. They become preselected Catalog filters and prefill the Health
// Profile form once the User consents. Nothing here is sent to the server.

const deviceAnswersSchema = z.object({
  dietType: z.enum(DIET_TYPES).nullable(),
  allergies: z.array(z.enum(ALLERGIES)),
});

/** The answers to keep on the device: diet and allergies; null when neither was answered. */
export function answersKeptOnDevice(answers: HealthForm): DietaryRestrictions | null {
  if (answers.dietType === null && !answers.allergies.length) return null;
  return { dietType: answers.dietType, allergies: answers.allergies };
}

export function serializeDeviceAnswers(answers: DietaryRestrictions): string {
  return JSON.stringify(answers);
}

/** The saved answers, or null when there are none or they can't be read. */
export function parseDeviceAnswers(saved: string | undefined): DietaryRestrictions | null {
  if (!saved) return null;
  try {
    const parsed = deviceAnswersSchema.safeParse(JSON.parse(saved));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The Catalog's preselected manual filters: the User can change them like any other. */
export function catalogFiltersFromAnswers(answers: DietaryRestrictions | null): RecipeFilters {
  return healthProfileFilters(answers);
}

/** The Health Profile form starting from the answers where the profile holds nothing yet. */
export function prefillFromDevice(
  form: HealthForm,
  answers: DietaryRestrictions | null,
): HealthForm {
  if (!answers) return form;
  return {
    ...form,
    dietType: form.dietType ?? answers.dietType,
    allergies: form.allergies.length ? form.allergies : answers.allergies,
  };
}
