# The API builds the Nutritionist's context, and a Red Flag gate shapes the request before the model

Before every Nutritionist request the API assembles the context in code (`apps/api/src/nutritionist/prompt.ts`) and puts it in the system prompt: the Health Profile (sex, age, height, weight, body fat, activity level, Goal and pace, diet, allergies, disliked Products by name), the Daily Targets from `dailyTargets()`, the Household's 30 newest Personal Recipes with Nutrition per serving, and the Meal Plan for the 7 days from the User's today with each day's Daily Nutrition and whether it is under, on or over the Daily Targets (`targetProgress`). Every number is computed by the shared code (ADR 0006) and rounded; the model is told to quote them and never to calculate or invent one. The app sends its calendar date as `today` with each message, so the week starts on the User's day; without it the API takes the UTC date.

Health data reaches the model only with consent (ADR 0018): without a Health Profile row the prompt says the User has none and carries no health field. Recipes and the Meal Plan are Household data, not health data, and are always included.

The Red Flag gate is plain code, run before the model is called: `nutritionistRedFlags(context)` (the stored conditions plus age under 18, from `redFlags()`). With any, the request carries no Daily Targets and no target progress, the prompt names the Red Flags and tells the model not to build a meal plan or diet nor give calorie, macronutrient or weight-change targets, and to refer the User to a doctor or registered dietitian; tools that build a plan (Meal Plan Proposals) are not offered to the model at all. General cooking and recipe questions are still answered. The app shows the referral from the Health Profile and a "not medical advice" disclaimer at the top of every Conversation.

## Considered options

- Refusing every message on a Red Flag with a fixed reply, without calling the model: safest, but it shuts these Users out of cooking questions too, while the PRD only asks that no plan be built.
- Nutrition computed by the model from the recipe text: the arithmetic errors ADR 0006 exists to avoid.

## Consequences

- The API computes Nutrition for the prompt with the same shared code the app uses; it still returns none (ADR 0024).
- Numbers the model's actions produce are never taken from the model: a Proposal's Nutrition and any totals are computed by code after the model answers, and plan-building Proposals are checked against the safe limits there.
- A long context costs input tokens on every message; the 30-recipe and 7-day bounds keep it small.
