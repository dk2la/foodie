import { createHash, timingSafeEqual } from "node:crypto";
import { createMiddleware } from "hono/factory";

/** The header CloudFront adds to every request it forwards to the API (ADR 0067). */
export const ORIGIN_SECRET_HEADER = "x-origin-secret";

/** Compares two secrets in constant time, whatever their lengths. */
export function sameSecret(a: string, b: string) {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * Answers 403 to every request that does not carry the origin secret, so only CloudFront can
 * reach the Function URL. Without a secret configured (local dev, tests) it lets everything through.
 */
export function requireOriginSecret(secret: string | null | undefined) {
  return createMiddleware(async (c, next) => {
    if (!secret) return next();
    const sent = c.req.header(ORIGIN_SECRET_HEADER);
    if (sent === undefined || !sameSecret(sent, secret)) {
      return c.json({ error: "forbidden" as const }, 403);
    }
    return next();
  });
}
