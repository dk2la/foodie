import { isNotNull, sql } from "drizzle-orm";
import type { Db } from "../client.js";
import { productNames } from "../schema/product-names.js";
import { products } from "../schema/products.js";
import type { TranslatedLanguage } from "./languages.js";
import type { ProductNames } from "./names.js";

const BATCH_SIZE = 1000;

/**
 * Upserts translated Product names, matching Products by USDA FDC id, in one transaction.
 * Run it after importProducts. Names for FDC ids that are not in the database are skipped.
 * Returns the number of names written.
 */
export async function importProductNames(db: Db, names: ProductNames): Promise<number> {
  return db.transaction(async (tx) => {
    const ids = await tx
      .select({ id: products.id, fdcId: products.fdcId })
      .from(products)
      .where(isNotNull(products.fdcId));
    const productIdByFdcId = new Map(ids.map((p) => [String(p.fdcId), p.id]));
    const rows = Object.entries(names).flatMap(([language, map]) =>
      Object.entries(map).flatMap(([fdcId, name]) => {
        const productId = productIdByFdcId.get(fdcId);
        return productId ? [{ productId, language: language as TranslatedLanguage, name }] : [];
      }),
    );
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      await tx
        .insert(productNames)
        .values(rows.slice(i, i + BATCH_SIZE))
        .onConflictDoUpdate({
          target: [productNames.productId, productNames.language],
          set: { name: sql`excluded.name` },
        });
    }
    return rows.length;
  });
}
