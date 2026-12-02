/**
 * Product events sent to PostHog, by name, with their properties.
 * Every event the app or the API sends is listed here, so names and properties stay typed.
 *
 * Properties must never carry personal or health data: no names, emails, free text,
 * body measurements, goals, allergies or Nutrition targets. The User is identified
 * only by their opaque id.
 */
export interface AnalyticsEvents {
  /** The app started. */
  app_opened: Record<string, never>;
}

export type AnalyticsEventName = keyof AnalyticsEvents;
