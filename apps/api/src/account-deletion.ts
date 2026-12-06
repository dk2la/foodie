import { type Db, schema } from "@foodie/db";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { type AccountDeletionDeps, deleteAccount } from "./account.js";
import type { Auth } from "./auth.js";
import { withinRateLimit } from "./rate-limit.js";

// Deleting an account on the website without the app (ADR 0069): the User asks for a code by
// email, then confirms with it. The code is the email one-time-code sign-in's own, and the
// deletion is the app's `deleteAccount`. Public, so every request is rate-limited.

const { users } = schema;

/** Deletion codes one email may be sent per hour. */
export const DELETION_CODES_PER_EMAIL = 3;
/** Requests (codes and confirmations) one IP address may make per hour. */
export const DELETION_REQUESTS_PER_IP = 10;
const HOUR_SECONDS = 60 * 60;

const emailInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.string().email().max(320)),
});
const confirmInput = emailInput.extend({ code: z.string().trim().min(1).max(20) });

const TOO_MANY = { error: "too_many_requests" as const };

/**
 * The viewer's IP address: CloudFront's `CloudFront-Viewer-Address` (`ip:port`) behind the
 * distribution (ADR 0067); one shared key when it is missing, as in local dev.
 */
function viewerIp(c: Context): string {
  const address = c.req.header("cloudfront-viewer-address");
  if (!address) return "unknown";
  const port = address.lastIndexOf(":");
  return port > 0 ? address.slice(0, port) : address;
}

export function accountDeletionRoutes(db: Db | null, auth: Auth | null, deps: AccountDeletionDeps) {
  const ipAllowed = (c: Context) =>
    withinRateLimit(
      db as Db,
      `account-deletion:ip:${viewerIp(c)}`,
      DELETION_REQUESTS_PER_IP,
      HOUR_SECONDS,
    );

  return (
    new Hono()
      // The website calls these from its own origin; no cookies or sessions are involved.
      .use(cors({ origin: "*", allowMethods: ["POST"], allowHeaders: ["Content-Type"] }))
      .use(async (c, next) => {
        if (!db || !auth) return c.json({ error: "database is not configured" as const }, 503);
        await next();
      })
      .post("/code", zValidator("json", emailInput), async (c) => {
        const { email } = c.req.valid("json");
        if (!(await ipAllowed(c))) return c.json(TOO_MANY, 429);
        const emailAllowed = await withinRateLimit(
          db as Db,
          `account-deletion:email:${email}`,
          DELETION_CODES_PER_EMAIL,
          HOUR_SECONDS,
        );
        if (!emailAllowed) return c.json(TOO_MANY, 429);
        // Only an email linked to an account gets a code; the answer is the same either way,
        // so the page can't tell which emails have accounts.
        const [user] = await (db as Db)
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.email, email), eq(users.emailVerified, true)));
        if (user) {
          try {
            await (auth as Auth).api.sendVerificationOTP({ body: { email, type: "sign-in" } });
          } catch (error) {
            // Answering differently would tell the page this email has an account.
            console.error("Sending an account deletion code failed", error);
            Sentry.captureException(error);
          }
        }
        return c.json({ sent: true as const }, 200);
      })
      .post("/confirm", zValidator("json", confirmInput), async (c) => {
        const { email, code } = c.req.valid("json");
        if (!(await ipAllowed(c))) return c.json(TOO_MANY, 429);
        let userId: string;
        try {
          // Uses the code up, as signing in does; wrong codes count toward its attempt limit.
          const signedIn = await (auth as Auth).api.signInEmailOTP({ body: { email, otp: code } });
          userId = signedIn.user.id;
        } catch {
          return c.json({ error: "invalid_code" as const }, 400);
        }
        await deleteAccount(db as Db, userId, deps);
        return c.json({ deleted: true as const }, 200);
      })
  );
}
