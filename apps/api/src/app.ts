import type { Db } from "@foodie/db";
import { Hono } from "hono";
import { deleteAccount } from "./account.js";
import type { Auth } from "./auth.js";
import { requireCaller } from "./caller.js";
import { reportError } from "./observability.js";
import { hasEntitlement, type ProConfig, revenueCatWebhook } from "./pro.js";
import { productsRoutes } from "./products.js";

export interface AppDeps {
  /** Null when DATABASE_URL is not set: the API still starts, database routes answer 503. */
  db: Db | null;
  /** Null exactly when `db` is. */
  auth: Auth | null;
  /** Webhook secret and free features; by default the webhook is off and every feature is Pro only. */
  pro?: ProConfig;
}

const PRO_DEFAULTS: ProConfig = { webhookAuth: null, freeFeatures: new Set() };

export function createApp({ db, auth, pro = PRO_DEFAULTS }: AppDeps) {
  const authed = requireCaller(auth, db);

  return new Hono()
    .get("/health", (c) =>
      c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
    )
    .on(["GET", "POST"], "/api/auth/*", (c) =>
      auth ? auth.handler(c.req.raw) : c.json({ error: "database is not configured" }, 503),
    )
    .get("/me", authed, async (c) => {
      const { userId, householdId, isGuest } = c.var.caller;
      // authed guarantees db; the guard keeps the type narrow.
      const isPro = db ? await hasEntitlement(db, userId) : false;
      return c.json({ user: { id: userId, isGuest, isPro }, household: { id: householdId } }, 200);
    })
    .delete("/me", authed, async (c) => {
      // Account deletion: the User, their Household and all their data. The app confirms first.
      // `authed` answers 503 without a database, so `db` is set here.
      if (db) await deleteAccount(db, c.var.caller.userId);
      return c.json({ deleted: true as const }, 200);
    })
    .route("/webhooks", revenueCatWebhook(db, pro))
    .route("/products", productsRoutes(db))
    .onError(reportError);
}

export type AppType = ReturnType<typeof createApp>;
