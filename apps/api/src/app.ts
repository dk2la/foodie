import type { Db } from "@foodie/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import type { Auth } from "./auth.js";
import { requireCaller } from "./caller.js";
import { getLanguage, parseLanguageEdit, saveLanguage } from "./language.js";
import { reportError } from "./observability.js";
import { productsRoutes } from "./products.js";

export interface AppDeps {
  /** Null when DATABASE_URL is not set: the API still starts, database routes answer 503. */
  db: Db | null;
  /** Null exactly when `db` is. */
  auth: Auth | null;
}

export function createApp({ db, auth }: AppDeps) {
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
      // `authed` answers 503 without a database, so `db` is set here.
      const language = db ? await getLanguage(db, userId) : null;
      return c.json(
        { user: { id: userId, isGuest, language }, household: { id: householdId } },
        200,
      );
    })
    .put(
      "/me/language",
      authed,
      validator("json", (body, c) => {
        const edit = parseLanguageEdit(body);
        return "error" in edit ? c.json({ error: edit.error }, 400) : edit;
      }),
      async (c) => {
        if (!db) return c.json({ error: "database is not configured" as const }, 503);
        const { language: requested, changedAt } = c.req.valid("json");
        const { userId } = c.var.caller;
        const language = await saveLanguage(db, userId, requested, new Date(changedAt));
        return c.json({ language }, 200);
      },
    )
    .route("/products", productsRoutes(db))
    .onError(reportError);
}

export type AppType = ReturnType<typeof createApp>;
