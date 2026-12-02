import type { Db } from "@foodie/db";
import { Hono } from "hono";
import { reportError } from "./observability.js";
import { productsRoutes } from "./products.js";

export interface AppDeps {
  /** Null when DATABASE_URL is not set: the API still starts, database routes answer 503. */
  db: Db | null;
}

export function createApp({ db }: AppDeps) {
  return new Hono()
    .get("/health", (c) =>
      c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
    )
    .route("/products", productsRoutes(db))
    .onError(reportError);
}

export type AppType = ReturnType<typeof createApp>;
