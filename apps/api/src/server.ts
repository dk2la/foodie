import { createDb } from "@foodie/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { type Auth, createAuth } from "./auth.js";
import { initSentry } from "./observability.js";
import { readProConfig } from "./pro.js";

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) console.warn("DATABASE_URL is not set: database routes will answer 503");

const db = databaseUrl ? createDb(databaseUrl) : null;
let auth: Auth | null = null;
if (db) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set together with DATABASE_URL");
  auth = createAuth({ db, secret, baseURL: process.env.BETTER_AUTH_URL });
}

const pro = readProConfig(process.env);
if (db && !pro.webhookAuth) {
  console.warn("REVENUECAT_WEBHOOK_AUTH is not set: Pro purchases will not reach the API");
}

const app = createApp({ db, auth, pro });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on :${info.port}`);
});
