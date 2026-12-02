import { fileURLToPath } from "node:url";
import { migrate as runMigrations } from "drizzle-orm/postgres-js/migrator";
import type { Db } from "./client.js";

// `migrations/` sits next to both `src/` and `dist/`.
const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

export async function migrate(db: Db): Promise<void> {
  await runMigrations(db, { migrationsFolder });
}
