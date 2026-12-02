// Adds the hand-written Catalog Recipes to the database at DATABASE_URL (for development).
// Run after migrations and `products:import`, so Ingredients match their Products:
//   DATABASE_URL=... pnpm --filter @foodie/api catalog:seed
import { createDb } from "@foodie/db";
import { addCatalogRecipes } from "../catalog.js";
import { CATALOG_SEED } from "../catalog-seed.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must be set");

const db = createDb(url, { max: 1 });
try {
  const added = await addCatalogRecipes(db, CATALOG_SEED);
  console.log(`Added ${added} of ${CATALOG_SEED.length} Catalog Recipes`);
} finally {
  await db.close();
}
