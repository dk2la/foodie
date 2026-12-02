/**
 * Translates the committed Catalog Recipes into every UI language with a model through
 * OpenRouter (ADR 0045). Only missing or outdated translations are made (the English changed
 * since); quantities, units, Products and timers are never sent to the model. A translation that
 * does not line up with its Recipe or changes a number is left out and reported. Progress is
 * saved after every Recipe. The owner reviews the result in a PR before it is merged and seeded.
 *
 * Needs OPENROUTER_API_KEY. It runs in the "Translate Catalog" GitHub Actions workflow (and after
 * "Generate Catalog"), which takes the key from the repository secrets.
 *
 *   pnpm --filter @foodie/api catalog:translate [--languages ru,fr] [--model ...] [--summary f.md]
 */
import { appendFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { CATALOG_FILE, readCatalogSeed, writeJsonFile } from "../catalog-seed.js";
import {
  languagesToTranslate,
  TRANSLATED_LANGUAGES,
  type TranslatedLanguage,
  translateCatalogRecipe,
} from "../catalog-translation.js";
import { DEFAULT_MODEL, openRouterAsk } from "./openrouter.js";

const { values } = parseArgs({
  options: {
    languages: { type: "string" },
    model: { type: "string" },
    summary: { type: "string" },
  },
});
const languages = values.languages
  ? values.languages.split(",").map((l) => {
      const language = TRANSLATED_LANGUAGES.find((t) => t === l.trim());
      if (!language) throw new Error(`--languages: unknown "${l}"`);
      return language;
    })
  : TRANSLATED_LANGUAGES;
const modelId = values.model || DEFAULT_MODEL;
const { ask, costUsd } = openRouterAsk(modelId);

const catalog = await readCatalogSeed();
let made = 0;
const failures: string[] = [];
for (const seed of catalog) {
  const todo: TranslatedLanguage[] = languagesToTranslate(seed, languages);
  if (!todo.length) continue;
  const results = await Promise.allSettled(
    todo.map((language) => translateCatalogRecipe(seed, language, ask)),
  );
  for (const [i, result] of results.entries()) {
    const language = todo[i] as TranslatedLanguage;
    if (result.status === "fulfilled") {
      seed.translations[language] = result.value;
      made++;
    } else {
      failures.push(`- ${seed.recipe.title}: ${(result.reason as Error).message}`);
      console.error(failures.at(-1));
    }
  }
  // Languages in UI order, so diffs stay stable.
  seed.translations = Object.fromEntries(
    TRANSLATED_LANGUAGES.flatMap((l) => (seed.translations[l] ? [[l, seed.translations[l]]] : [])),
  );
  await writeJsonFile(CATALOG_FILE, catalog);
  console.log(`${seed.recipe.title}: ${todo.join(", ")}`);
}

const header = `Made ${made} Catalog Recipe translations with \`${modelId}\` for $${costUsd().toFixed(2)}; ${failures.length} failed and still show in English (or the outdated translation) until the next run.`;
console.log(header);
if (values.summary) {
  await appendFile(values.summary, `${header}\n\n${failures.join("\n")}\n`);
}
