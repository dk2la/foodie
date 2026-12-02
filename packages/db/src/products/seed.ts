import { readFile } from "node:fs/promises";
import type { ProductSeed } from "./usda.js";

/** The curated USDA Products, committed to the repo. Same path from src/ and dist/. */
export const SEED_FILE = new URL("../../seed/usda-products.json", import.meta.url);

export async function readProductSeed(): Promise<ProductSeed[]> {
  return JSON.parse(await readFile(SEED_FILE, "utf8"));
}
