// The runtime settings the deploy passes to the Lambdas (ADR 0067). `cdk synth`/`cdk deploy`
// reads each name below from its own environment (the deploy workflow fills it from GitHub
// secrets and variables) and sets it on the function; an unset or empty name is left off, so the
// code's default applies and the integration stays off. Nothing is read from local files.
// The deploy workflow passes exactly these names.

/** Settings of the API Lambda. `IMPORT_QUEUE_URL` comes from the stack's own queue instead. */
export const API_ENV_NAMES = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  // From the GitHub secret SENTRY_DSN_API.
  "SENTRY_DSN",
  "POSTHOG_KEY",
  "POSTHOG_HOST",
  "APPLE_BUNDLE_ID",
  "GOOGLE_WEB_CLIENT_ID",
  "GOOGLE_IOS_CLIENT_ID",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "REVENUECAT_WEBHOOK_AUTH",
  "REVENUECAT_SECRET_API_KEY",
  // HMAC key for used Trial Imports across account deletion (ADR 0068).
  "TRIAL_IMPORT_HMAC_SECRET",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "R2_PUBLIC_URL",
  "OPENROUTER_API_KEY",
  "EXPO_ACCESS_TOKEN",
  // The value CloudFront sends in `x-origin-secret`; the API answers 403 without it.
  "ORIGIN_SECRET",
  // Hand-tuned settings (GitHub variables).
  "AI_MODELS",
  "AI_QUOTAS",
  "AI_MONTHLY_BUDGET_USD",
  "FREE_FEATURES",
] as const;

/** Settings of the import worker Lambda. */
export const WORKER_ENV_NAMES = [
  "DATABASE_URL",
  "OPENROUTER_API_KEY",
  // The API's Sentry project, as before (GitHub secret SENTRY_DSN_API).
  "SENTRY_DSN",
  "POSTHOG_KEY",
  "POSTHOG_HOST",
  // Only needed once Expo "enhanced push security" is on (ADR 0057).
  "EXPO_ACCESS_TOKEN",
  // Hand-tuned settings (GitHub variables).
  "AI_MODELS",
  "AI_QUOTAS",
  "AI_MONTHLY_BUDGET_USD",
] as const;

export type Env = Record<string, string | undefined>;

/** The non-empty values among `names` in `source`. */
export function pickEnv(source: Env, names: readonly string[]): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of names) {
    const value = source[name];
    if (value) picked[name] = value;
  }
  return picked;
}

/** Fails the synth on settings the API would refuse to start with. */
export function checkApiEnv(source: Env): void {
  if (source.DATABASE_URL && !source.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET must be set together with DATABASE_URL");
  }
}
