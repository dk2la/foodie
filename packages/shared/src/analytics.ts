import type { ImportJobError, ImportSource } from "./import-draft.js";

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
  /**
   * An Import finished, sent by the API or the import worker (ADR 0010, ADR 0054): where it read
   * from and whether it made an Import Draft, for the success rate per source. No link, no text.
   */
  import_finished: {
    source: ImportSource;
    succeeded: boolean;
    /** Why it failed; null when it succeeded. `page_unavailable`: Site Import could not open the page. */
    error: ImportJobError | "page_unavailable" | null;
  };
}

export type AnalyticsEventName = keyof AnalyticsEvents;
