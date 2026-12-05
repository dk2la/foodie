import type { AnalyticsEventName, AnalyticsEvents } from "@foodie/shared";
import { PostHog } from "posthog-node";

type Env = Record<string, string | undefined>;

type Capture = (message: {
  distinctId: string;
  event: string;
  properties: Record<string, unknown>;
}) => Promise<void>;

export interface Analytics {
  /** Sends a product event to PostHog for the User with this id; never throws. */
  track<E extends AnalyticsEventName>(
    userId: string,
    event: E,
    properties: AnalyticsEvents[E],
  ): Promise<void>;
}

const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

/**
 * Analytics sends only when the API runs in production with `POSTHOG_KEY` set,
 * so tests and local development send nothing.
 */
export function createAnalytics(
  env: Env,
  connect: (key: string, host: string) => Capture = connectPostHog,
): Analytics {
  const key = env.POSTHOG_KEY;
  if (!key || env.NODE_ENV !== "production") return { track: async () => {} };
  const capture = connect(key, env.POSTHOG_HOST || DEFAULT_POSTHOG_HOST);
  return {
    // A lost event must never fail the request that sent it.
    track: (userId, event, properties) =>
      capture({ distinctId: userId, event, properties }).catch((error: unknown) => {
        console.warn(`PostHog event ${event} was not sent`, error);
      }),
  };
}

function connectPostHog(key: string, host: string): Capture {
  const client = new PostHog(key, { host });
  // Lambda freezes the instance after the response, so send each event right away.
  return (message) => client.captureImmediate(message);
}

export const analytics = createAnalytics(process.env);
