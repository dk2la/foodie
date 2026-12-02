import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { initSentry } from "./observability.js";

initSentry(process.env);

const port = Number(process.env.PORT ?? 8080);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on :${info.port}`);
});
