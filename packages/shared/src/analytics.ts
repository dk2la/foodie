import type { VideoPlatform } from "./import-draft.js";

/**
 * Product events sent to PostHog, by name, with their properties.
 * Every event the app or the API sends is listed here, so names and properties stay typed.
 * `docs/observability.md` lists the PostHog insights built on them.
 *
 * Properties must never carry personal or health data: no names, emails, free text, recipe
 * text, URLs, body measurements, goals, allergies or Nutrition targets. The User is identified
 * only by their opaque id; a Household only by `household_id`.
 */
export interface AnalyticsEvents {
  // --- App (mobile) ---

  /** The app started. */
  app_opened: Record<string, never>;
  /** The User finished onboarding (answers themselves are never sent). */
  onboarding_completed: Record<string, never>;
  /** Cooking Mode opened on a Recipe. */
  cooking_mode_started: Record<string, never>;
  /** The paywall was asked for by a Pro feature (`profile`: the Get Pro button). */
  paywall_shown: { feature: string };
  /** The paywall closed; `already-pro`: the store had Pro, so it was not shown. */
  paywall_closed: { feature: string; outcome: PaywallOutcomeName };

  // --- API (server-side) ---

  /** A Personal Recipe was created: typed in, or confirmed from an Import Draft. */
  recipe_created: { household_id: string; source: "manual" | ImportSource };
  /** A Planned Meal was added to the Household's Meal Plan. */
  planned_meal_added: { household_id: string };
  /** A Shopping List was built from the Meal Plan. */
  shopping_list_generated: { household_id: string; days: number; items: number };
  /** An Import ended: `draft` on success, otherwise why it failed. */
  import_finished: { source: ImportSource; outcome: string };
  /** RevenueCat: the first purchase of Pro (`trial`: it starts with a free trial). */
  pro_purchased: { trial: boolean };
  /** RevenueCat: Pro renewed (`trial_conversion`: the trial turned into a paid period). */
  pro_renewed: { trial_conversion: boolean };
  /** RevenueCat: Pro ended. */
  pro_expired: Record<string, never>;
  /** One paid model call through the AI gateway, as logged in `ai_requests`. */
  ai_request: {
    task: string;
    model: string;
    cost_usd: number;
    input_tokens: number;
    output_tokens: number;
  };
}

/** Where an Import came from: a site link, pasted text, or a video platform. */
export type ImportSource = "site" | "text" | VideoPlatform | "video";

/** How the paywall ended (mirrors `PaywallOutcome` in the app). */
export type PaywallOutcomeName =
  | "purchased"
  | "restored"
  | "already-pro"
  | "cancelled"
  | "error"
  | "unavailable";

export type AnalyticsEventName = keyof AnalyticsEvents;
