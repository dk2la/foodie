import { Hono } from "hono";
import { reportError } from "./observability.js";

export const app = new Hono()
  .get("/health", (c) =>
    c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
  )
  .onError(reportError);

export type AppType = typeof app;
