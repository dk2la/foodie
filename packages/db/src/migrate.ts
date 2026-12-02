import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { Db } from "./client.js";

/** Same path from src/ and dist/. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Applies pending drizzle-kit migrations. */
export function migrateDb(db: Db): Promise<void> {
  return migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
