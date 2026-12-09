import { type Db, searchProducts } from "@foodie/db";
import { isLanguage, LANGUAGES } from "@foodie/shared";
import { Hono, type MiddlewareHandler } from "hono";
import type { CallerEnv } from "./caller.js";

const MAX_LIMIT = 50;
const MAX_QUERY_LENGTH = 100;

/** Product search; needs a session, so the Catalog link stays the only public read (ADR 0033). */
export function productsRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>().get("/search", authed, async (c) => {
    if (!db) return c.json({ error: "database is not configured" }, 503);
    const q = (c.req.query("q") ?? "").trim();
    if (!q || q.length > MAX_QUERY_LENGTH) {
      return c.json({ error: `q must be 1-${MAX_QUERY_LENGTH} characters` }, 400);
    }
    const lang = c.req.query("lang") ?? "en";
    if (!isLanguage(lang)) {
      return c.json({ error: `lang must be one of ${LANGUAGES.join(", ")}` }, 400);
    }
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), MAX_LIMIT);
    return c.json({ products: await searchProducts(db, q, { language: lang, limit }) }, 200);
  });
}
