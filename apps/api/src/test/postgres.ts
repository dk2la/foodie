import { PostgreSqlContainer } from "@testcontainers/postgresql";

export interface TestPostgres {
  url: string;
  stop: () => Promise<unknown>;
}

/**
 * Starts a throwaway Postgres in Docker. Returns null when Docker is unavailable locally so
 * DB tests skip; in CI (CI=true) a missing Docker fails the run instead.
 */
export async function startTestPostgres(): Promise<TestPostgres | null> {
  try {
    const container = await new PostgreSqlContainer("postgres:17-alpine").start();
    return { url: container.getConnectionUri(), stop: () => container.stop() };
  } catch (error) {
    if (process.env.CI) throw error;
    console.warn(`Skipping Postgres tests: ${(error as Error).message.split("\n")[0]}`);
    return null;
  }
}
