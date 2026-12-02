import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./src/test/global-setup.ts"],
    // Testcontainers needs time to pull and start Postgres on a cold CI runner.
    hookTimeout: 120_000,
  },
});
