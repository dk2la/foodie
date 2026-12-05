import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { initSentry } from "./observability.js";
import { wireAppDeps } from "./wiring.js";

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);
const app = createApp(wireAppDeps(process.env));

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on :${info.port}`);
});
