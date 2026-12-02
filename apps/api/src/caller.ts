import type { Db } from "@foodie/db";
import { createMiddleware } from "hono/factory";
import type { Auth } from "./auth.js";
import { ensureHousehold } from "./households.js";

/** Who is calling: every authenticated query is scoped by these ids. */
export type Caller = {
  userId: string;
  householdId: string;
  isGuest: boolean;
};

export type CallerEnv = { Variables: { caller: Caller } };

/**
 * Middleware for authenticated routes: answers 401 without a valid session,
 * otherwise puts the caller's User and Household into `c.var.caller`.
 */
export function requireCaller(auth: Auth | null, db: Db | null) {
  return createMiddleware<CallerEnv>(async (c, next) => {
    if (!auth || !db) return c.json({ error: "database is not configured" as const }, 503);

    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "unauthorized" as const }, 401);

    const { householdId } = await ensureHousehold(db, session.user.id);
    c.set("caller", {
      userId: session.user.id,
      householdId,
      isGuest: session.user.isAnonymous === true,
    });
    await next();
  });
}
