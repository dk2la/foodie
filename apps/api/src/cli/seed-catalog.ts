// Adds the committed Catalog Recipes (seed/catalog-recipes.json) to the database at
// DATABASE_URL. Idempotent: Recipes already there keep their rows and get the seed's current
// translations (ADR 0040), so it runs on every deploy.
// Run after migrations and `products:import`, so Ingredients match their Products:
//   DATABASE_URL=... pnpm --filter @foodie/api catalog:seed
import { createDb } from "@foodie/db";
import { addCatalogRecipes } from "../catalog.js";
import { readCatalogSeed } from "../catalog-seed.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must be set");

const seeds = await readCatalogSeed();
const db = createDb(url, { max: 1 });
try {
  const added = await addCatalogRecipes(db, seeds);
  console.log(`Added ${added} of ${seeds.length} Catalog Recipes`);
} finally {
  await db.close();
}
