import { createDb } from "@foodie/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { initSentry } from "./observability.js";

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) console.warn("DATABASE_URL is not set: database routes will answer 503");

const app = createApp({ db: databaseUrl ? createDb(databaseUrl) : null });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on :${info.port}`);
});
