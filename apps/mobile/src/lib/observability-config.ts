export interface ObservabilityConfig {
  /** Sentry DSN, or undefined when crash reporting is off. */
  sentryDsn: string | undefined;
  /** PostHog project key and host, or undefined when analytics is off. */
  posthog: { key: string; host: string } | undefined;
}

const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

/**
 * Reads the Sentry and PostHog keys that `app.config.ts` puts into `extra` at build time.
 * Both stay off in development builds and when a key is missing (tests, local runs, forks).
 */
export function observabilityConfigFrom(
  extra: Record<string, unknown> | undefined,
  isDev: boolean,
): ObservabilityConfig {
  if (isDev) return { sentryDsn: undefined, posthog: undefined };
  const sentryDsn = nonEmpty(extra?.sentryDsn);
  const posthogKey = nonEmpty(extra?.posthogKey);
  return {
    sentryDsn,
    posthog: posthogKey
      ? { key: posthogKey, host: nonEmpty(extra?.posthogHost) ?? DEFAULT_POSTHOG_HOST }
      : undefined,
  };
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
