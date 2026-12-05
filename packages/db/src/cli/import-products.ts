/**
 * Applies migrations and loads the curated USDA Products and their translated names into the
 * database at DATABASE_URL. Safe to run repeatedly: everything is upserted.
 */
import { createDb } from "../client.js";
import { migrateDb } from "../migrate.js";
import { importProducts } from "../products/import.js";
import { importProductNames } from "../products/import-names.js";
import { readProductNames } from "../products/names.js";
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
  const names = await importProductNames(db, await readProductNames());
  console.log(`Imported ${names} translated Product names`);
} finally {
  await db.close();
}
