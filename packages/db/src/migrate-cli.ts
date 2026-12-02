import { createDb } from "./client.js";
import { migrate } from "./migrate.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set");

const db = createDb(databaseUrl);
try {
  await migrate(db);
  console.log("Migrations applied");
} finally {
  await db.close();
}
