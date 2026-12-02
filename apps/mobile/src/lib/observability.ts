import type { AnalyticsEventName, AnalyticsEvents } from "@foodie/shared";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import PostHog from "posthog-react-native";
import { observabilityConfigFrom } from "./observability-config";
import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

// Crash reporting (Sentry) and product analytics (PostHog). Both are off in development
// and when the build has no keys. Only the opaque User id is sent: no PII, no health data
// (`./sentry-scrub`).

const config = observabilityConfigFrom(Constants.expoConfig?.extra, __DEV__);

if (config.sentryDsn) {
  Sentry.init({
    dsn: config.sentryDsn,
    sendDefaultPii: false,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
}

const posthog = config.posthog
  ? new PostHog(config.posthog.key, { host: config.posthog.host, disableGeoip: true })
  : undefined;

/** Wraps the root component so render errors and touches reach Sentry. */
export const withErrorReporting = Sentry.wrap;

/** Sends a product event to PostHog. */
export function track<E extends AnalyticsEventName>(
  event: E,
  properties: AnalyticsEvents[E],
): void {
  posthog?.capture(event, properties);
}

/** Ties later events and crashes to the User. */
export function identifyUser(userId: string): void {
  posthog?.identify(userId);
  Sentry.setUser({ id: userId });
}

/** Stops tying events and crashes to the current User, e.g. on sign-out. */
export function forgetUser(): void {
  posthog?.reset();
  Sentry.setUser(null);
}

track("app_opened", {});
