/**
 * Applies migrations and loads the curated USDA Products into the database at DATABASE_URL.
 * Safe to run repeatedly: Products are upserted by FDC id.
 */
import { createDb } from "../client.js";
import { migrateDb } from "../migrate.js";
import { importProducts } from "../products/import.js";
import { readProductSeed } from "../products/seed.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const db = createDb(url, { max: 1 });
try {
  await migrateDb(db);
  const count = await importProducts(db, await readProductSeed());
  console.log(`Imported ${count} Products`);
} finally {
  await db.close();
}
