import type { Db } from "@foodie/db";

/** The database in a route handler: `authed` answers 503 before any handler runs without one. */
export function requireDb(db: Db | null): Db {
  if (!db) throw new Error("database is not configured");
  return db;
}
