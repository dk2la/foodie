import type { Db } from "@foodie/db";
import type { Language } from "@foodie/shared";
import { getLanguage, LANGUAGE_NAMES } from "../language.js";

// What the Nutritionist knows before every reply. More of it (Health Profile, Goal, Daily
// Targets, Red Flags, a summary of Recipes and the Meal Plan) comes with #71.

/** What the API tells the model about the User on every request. */
export type NutritionistContext = {
  /** The UI language: the default language of replies. */
  language: Language | null;
};

export async function loadNutritionistContext(
  db: Db,
  userId: string,
): Promise<NutritionistContext> {
  return { language: await getLanguage(db, userId) };
}

/** The system prompt of a Nutritionist request. */
export function nutritionistSystemPrompt({ language }: NutritionistContext): string {
  return [
    "You are the Nutritionist in Foodie, a recipe and meal planning app.",
    "You discuss nutrition, eating habits, recipes and meal planning, and suggest practical changes based on evidence-based guidelines.",
    "Keep replies short and concrete; use plain text with simple lists, no tables.",
    "You are not a doctor: for symptoms, medical conditions, medication, pregnancy or eating disorders, recommend a doctor or a registered dietitian.",
    "Stay on food, nutrition and cooking; politely decline other topics.",
    `Reply in the language the user writes in${language ? `; if unclear, in ${LANGUAGE_NAMES[language]}` : ""}.`,
  ].join("\n");
}
