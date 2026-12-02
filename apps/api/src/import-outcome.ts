import type { AnalyticsEvents, ImportSource } from "@foodie/shared";
import * as Sentry from "@sentry/node";
import type { Analytics } from "./analytics.js";

// Every Import records its source and outcome as a PostHog event, so the owner sees the
// success rate per source and notices when a platform starts blocking imports (ADR 0010,
// ADR 0053).

/**
 * Sends `import_finished` for an Import that just finished: `error` null when it made an
 * Import Draft. Never throws: a lost event must not fail the Import.
 */
export async function trackImport(
  analytics: Analytics,
  userId: string,
  source: ImportSource,
  error: AnalyticsEvents["import_finished"]["error"],
): Promise<void> {
  try {
    await analytics.track(userId, "import_finished", { source, succeeded: error === null, error });
  } catch (cause) {
    console.error("Sending import_finished failed", cause);
    Sentry.captureException(cause);
  }
}
