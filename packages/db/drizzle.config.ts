import { defineConfig } from "drizzle-kit";

// `pnpm --filter @foodie/db generate` writes a migration for schema changes; it needs no database.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
});
