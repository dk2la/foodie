import { readFile } from "node:fs/promises";
import type { ProductFacts } from "./facts.js";
import type { ProductSeed } from "./usda.js";

/** The curated USDA Products, committed to the repo. Same path from src/ and dist/. */
export const SEED_FILE = new URL("../../seed/usda-products.json", import.meta.url);

/** Per-piece weight, density, Store Section, Pantry Staple default, diet and allergens, by FDC id. */
export const FACTS_FILE = new URL("../../seed/product-facts.json", import.meta.url);

export type ProductFactsSeed = { fdcId: number } & ProductFacts;

/** A Product as the import writes it: USDA nutrition plus its facts. */
export type ProductRow = ProductSeed & ProductFacts;

const NO_FACTS: ProductFacts = {
  pieceWeightG: null,
  densityGPerMl: null,
  storeSection: "other",
  pantryStaple: false,
  diet: null,
  allergens: null,
};

/** Reads the committed seed files and joins each Product with its facts by FDC id. */
export async function readProductSeed(): Promise<ProductRow[]> {
  const [seed, facts]: [ProductSeed[], ProductFactsSeed[]] = await Promise.all([
    readFile(SEED_FILE, "utf8").then(JSON.parse),
    readFile(FACTS_FILE, "utf8").then(JSON.parse),
  ]);
  const factsById = new Map(facts.map(({ fdcId, ...f }) => [fdcId, f]));
  return seed.map((p) => ({ ...p, ...(factsById.get(p.fdcId) ?? NO_FACTS) }));
}
