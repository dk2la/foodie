import * as Sentry from "@sentry/node";
import type { ErrorHandler } from "hono";

type Env = Record<string, string | undefined>;

/**
 * Starts Sentry when the API runs in production with `SENTRY_DSN` set; otherwise does nothing,
 * so tests and local development send nothing. Errors are tagged with the git commit.
 */
export function initSentry(env: Env): boolean {
  const dsn = env.SENTRY_DSN;
  if (!dsn || env.NODE_ENV !== "production") return false;
  Sentry.init({
    dsn,
    release: env.GIT_COMMIT,
    environment: env.SENTRY_ENVIRONMENT ?? "production",
    sendDefaultPii: false,
    beforeSend: scrubEvent,
  });
  return true;
}

/** Drops request bodies, headers, cookies and query strings, and keeps only the User id. */
export function scrubEvent<E extends Sentry.Event>(event: E): E {
  if (event.request) {
    delete event.request.data;
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.query_string;
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  return event;
}

/**
 * Reports an error to Sentry and waits for it to be sent: Cloud Run throttles the CPU once the
 * response is sent, and Lambda freezes once the handler returns.
 */
export async function captureError(err: unknown): Promise<void> {
  Sentry.captureException(err);
  await Sentry.flush(2000);
}

/** Hono error handler: reports the error to Sentry and answers 500 without details. */
export const reportError: ErrorHandler = async (err, c) => {
  await captureError(err);
  return c.json({ error: "internal_error" }, 500);
};
