import { sql } from "drizzle-orm";
import type { Db } from "../client.js";
import { products } from "../schema/products.js";
import type { ProductRow } from "./seed.js";

const BATCH_SIZE = 500;

/**
 * Upserts Products by USDA FDC id in one transaction. Idempotent: running it again with
 * the same seed changes nothing but `updated_at`. Returns the number of Products written.
 */
export async function importProducts(db: Db, seed: readonly ProductRow[]): Promise<number> {
  await db.transaction(async (tx) => {
    for (let i = 0; i < seed.length; i += BATCH_SIZE) {
      await tx
        .insert(products)
        .values(seed.slice(i, i + BATCH_SIZE))
        .onConflictDoUpdate({
          target: products.fdcId,
          set: {
            name: sql`excluded.name`,
            source: sql`excluded.source`,
            caloriesPer100g: sql`excluded.calories_per_100g`,
            proteinPer100g: sql`excluded.protein_per_100g`,
            fatPer100g: sql`excluded.fat_per_100g`,
            carbsPer100g: sql`excluded.carbs_per_100g`,
            pieceWeightG: sql`excluded.piece_weight_g`,
            densityGPerMl: sql`excluded.density_g_per_ml`,
            storeSection: sql`excluded.store_section`,
            pantryStaple: sql`excluded.pantry_staple`,
            diet: sql`excluded.diet`,
            allergens: sql`excluded.allergens`,
            updatedAt: sql`now()`,
          },
        });
    }
  });
  return seed.length;
}
