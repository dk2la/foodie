import { createMiddleware } from "hono/factory";
import { sameSecret } from "./secrets.js";

/** The header CloudFront adds to every request it forwards to the API (ADR 0067). */
export const ORIGIN_SECRET_HEADER = "x-origin-secret";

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
