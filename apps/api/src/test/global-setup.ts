import { createDb, migrateDb } from "@foodie/db";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** Migrated test database, or null when Docker is unavailable locally (DB tests skip). */
    databaseUrl: string | null;
  }
}

/**
 * Starts one throwaway Postgres for the whole test run and applies migrations.
 * TEST_DATABASE_URL points at an existing empty database instead. Without Docker, DB tests
 * skip locally; in CI (CI=true) a missing Docker fails the run.
 */
export default async function setup(project: TestProject) {
  let container: StartedPostgreSqlContainer | undefined;
  let databaseUrl = process.env.TEST_DATABASE_URL ?? null;
  if (!databaseUrl) {
    try {
      container = await new PostgreSqlContainer("postgres:17-alpine").start();
      databaseUrl = container.getConnectionUri();
    } catch (error) {
      if (process.env.CI) throw error;
      console.warn(`Skipping Postgres tests: ${(error as Error).message.split("\n")[0]}`);
    }
  }

  if (databaseUrl) {
    const db = createDb(databaseUrl, { max: 1 });
    try {
      await migrateDb(db);
    } finally {
      await db.close();
    }
  }

  project.provide("databaseUrl", databaseUrl);

  return async () => {
    await container?.stop();
  };
}
