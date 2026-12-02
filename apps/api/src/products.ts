import { type Db, searchProducts } from "@foodie/db";
import { Hono } from "hono";

const MAX_LIMIT = 50;
const MAX_QUERY_LENGTH = 100;

export function productsRoutes(db: Db | null) {
  return new Hono().get("/search", async (c) => {
    if (!db) return c.json({ error: "database is not configured" }, 503);
    const q = (c.req.query("q") ?? "").trim();
    if (!q || q.length > MAX_QUERY_LENGTH) {
      return c.json({ error: `q must be 1-${MAX_QUERY_LENGTH} characters` }, 400);
    }
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), MAX_LIMIT);
    return c.json({ products: await searchProducts(db, q, limit) }, 200);
  });
}
