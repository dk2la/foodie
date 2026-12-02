import { createDb, migrate } from "@foodie/db";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * Starts Postgres in a container and applies migrations once for the whole test run.
 * Set TEST_DATABASE_URL to use an already running, empty database instead.
 */
export default async function setup(project: TestProject) {
  let container: StartedPostgreSqlContainer | undefined;
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    databaseUrl = container.getConnectionUri();
  }

  const db = createDb(databaseUrl);
  try {
    await migrate(db);
  } finally {
    await db.close();
  }

  project.provide("databaseUrl", databaseUrl);

  return async () => {
    await container?.stop();
  };
}
