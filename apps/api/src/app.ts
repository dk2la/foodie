import type { Db } from "@foodie/db";
import { Hono } from "hono";
import type { Auth } from "./auth.js";
import { requireCaller } from "./caller.js";

export type AppDeps = { db: Db; auth: Auth };

export function createApp({ db, auth }: AppDeps) {
  const authed = requireCaller(auth, db);

  return new Hono()
    .get("/health", (c) =>
      c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
    )
    .on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))
    .get("/me", authed, (c) => {
      const { userId, householdId, isGuest } = c.var.caller;
      return c.json({ user: { id: userId, isGuest }, household: { id: householdId } }, 200);
    });
}

export type AppType = ReturnType<typeof createApp>;
