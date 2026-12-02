import { Hono } from "hono";

export const app = new Hono().get("/health", (c) =>
  c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
);

export type AppType = typeof app;
