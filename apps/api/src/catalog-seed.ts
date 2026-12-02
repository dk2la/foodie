import { readFile, writeFile } from "node:fs/promises";
import type { CatalogRecipeSeed } from "./catalog.js";
import type { CatalogVerification } from "./catalog-verification.js";

// The committed catalog (ADR 0009, ADR 0032): reviewed Catalog Recipes in English with their
// translations, loaded into the database by `addCatalogRecipes` on every deploy. Recipes the
// generation script flagged wait in the review file until fixed by hand and moved over.

/** Reviewed Catalog Recipes that are seeded. Same path from src/ and dist/. */
export const CATALOG_FILE = new URL("../seed/catalog-recipes.json", import.meta.url);

/** Generated Catalog Recipes that failed verification: not seeded. */
export const REVIEW_FILE = new URL("../seed/catalog-review.json", import.meta.url);

/** A flagged Catalog Recipe and what verification found. */
export type FlaggedCatalogRecipe = { seed: CatalogRecipeSeed } & CatalogVerification;

export async function readCatalogSeed(file: URL = CATALOG_FILE): Promise<CatalogRecipeSeed[]> {
  return JSON.parse(await readFile(file, "utf8"));
}

export async function readCatalogReview(file: URL = REVIEW_FILE): Promise<FlaggedCatalogRecipe[]> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Writes JSON with two-space indent and a final newline, so diffs stay reviewable. */
export async function writeJsonFile(file: URL, value: unknown): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}
