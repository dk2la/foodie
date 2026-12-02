import { readFile, writeFile } from "node:fs/promises";
import { TRANSLATED_LANGUAGES, type TranslatedLanguage } from "./languages.js";
import type { ProductSeed } from "./usda.js";

/** Product names in one language, keyed by USDA FDC id. */
export type NameMap = Record<string, string>;

/** Translated Product names per language, as committed in seed/product-names/<language>.json. */
export type ProductNames = Record<TranslatedLanguage, NameMap>;

/** Same path from src/ and dist/. */
export function namesFile(language: TranslatedLanguage): URL {
  return new URL(`../../seed/product-names/${language}.json`, import.meta.url);
}

export async function readNameMap(language: TranslatedLanguage): Promise<NameMap> {
  try {
    return JSON.parse(await readFile(namesFile(language), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export async function readProductNames(): Promise<ProductNames> {
  const entries = await Promise.all(
    TRANSLATED_LANGUAGES.map(async (l) => [l, await readNameMap(l)] as const),
  );
  return Object.fromEntries(entries) as ProductNames;
}

export async function writeNameMap(language: TranslatedLanguage, names: NameMap): Promise<void> {
  await writeFile(namesFile(language), formatNameMap(names));
}

/** One name per line, ordered by FDC id, so diffs stay readable. */
export function formatNameMap(names: NameMap): string {
  const lines = Object.keys(names)
    .sort((a, b) => Number(a) - Number(b))
    .map((id) => `${JSON.stringify(id)}:${JSON.stringify(names[id])}`);
  return lines.length ? `{\n${lines.join(",\n")}\n}\n` : "{}\n";
}

/** Products of the seed that have no name in the map yet, in seed order. */
export function untranslated(seed: readonly ProductSeed[], names: NameMap): ProductSeed[] {
  return seed.filter((p) => !names[p.fdcId]);
}

const MAX_NAME_LENGTH = 200;

/**
 * Keeps the usable part of a translation answer: names for the requested Products only,
 * trimmed, non-empty and of sane length. Anything else is dropped and retried next run.
 */
export function acceptTranslations(
  requested: readonly Pick<ProductSeed, "fdcId">[],
  answer: readonly { fdcId: number; name: string }[],
): NameMap {
  const wanted = new Set(requested.map((p) => p.fdcId));
  const accepted: NameMap = {};
  for (const { fdcId, name } of answer) {
    const clean = name.trim();
    if (wanted.has(fdcId) && clean && clean.length <= MAX_NAME_LENGTH) accepted[fdcId] = clean;
  }
  return accepted;
}
