/**
 * Fills missing translated Product names in seed/product-names/<language>.json with Claude.
 * Only Products without a name are sent, so re-running continues where the last run stopped
 * and never rewrites reviewed names. Progress is saved after every batch.
 *
 * Needs ANTHROPIC_API_KEY. It runs in the "Translate Products" GitHub Actions workflow, which
 * takes the key from the repository secrets; it is never stored in a file.
 *
 *   pnpm --filter @foodie/db products:translate [--languages ru,ja] [--limit 500]
 *
 * --languages  languages to fill (default: all translated languages)
 * --limit      at most this many new names per language in this run (default: all)
 */
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { TRANSLATED_LANGUAGES, type TranslatedLanguage } from "../products/languages.js";
import { acceptTranslations, readNameMap, untranslated, writeNameMap } from "../products/names.js";
import { readProductSeed } from "../products/seed.js";
import type { ProductSeed } from "../products/usda.js";

const MODEL = "claude-opus-5-5";
const BATCH_SIZE = 100;

const LANGUAGE_NAMES: Record<TranslatedLanguage, string> = {
  ru: "Russian",
  fr: "French",
  es: "Spanish (neutral international)",
  zh: "Simplified Chinese",
  pt: "Portuguese (Brazilian usage)",
  de: "German",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
};

const GUIDELINES = `You translate Product names from the USDA FoodData Central database for a recipe app.
You get a JSON object mapping USDA FDC id to an English USDA name, and return each name in the target language.

Rules:
- Write the name a home cook in that language would recognise in a shop or a recipe, not a word-for-word gloss. Use the common culinary word (e.g. "Onions, raw" -> ru "Лук репчатый, сырой", de "Zwiebeln, roh", ja "玉ねぎ, 生").
- Keep the USDA shape: the food itself first, then its qualifiers, separated by ASCII comma + space (", "), in every language, including Chinese, Japanese and Korean.
- Drop USDA grouping words that only classify the food when the rest already names it, so the name starts with the food: "Spices, paprika" -> "Paprika"; "Nuts, almonds, raw" -> "Almonds, raw"; "Fish, salmon, Atlantic, raw" -> "Salmon, Atlantic, raw"; "Game meat, deer, raw" -> "Venison, raw". Keep them when they carry meaning ("Cheese, cheddar" -> ru "Сыр чеддер").
- Keep every qualifier that changes nutrition: raw/cooked/method, fat percentages, with/without skin or salt, canned, dried, enriched, etc. Keep numbers and percentages as they are.
- Keep brand and trade names untranslated (Pillsbury, Oscar Mayer).
- Capitalise only the first letter where the script has case; qualifiers in lower case (except proper nouns and German nouns).
- One name per id: no explanations, notes or alternatives.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    translations: {
      type: "array",
      items: {
        type: "object",
        properties: { fdcId: { type: "integer" }, name: { type: "string" } },
        required: ["fdcId", "name"],
        additionalProperties: false,
      },
    },
  },
  required: ["translations"],
  additionalProperties: false,
};

const client = new Anthropic();

async function translateBatch(
  language: TranslatedLanguage,
  batch: readonly ProductSeed[],
): Promise<{ fdcId: number; name: string }[]> {
  const input = Object.fromEntries(batch.map((p) => [p.fdcId, p.name]));
  const message = await client.messages
    .stream({
      model: MODEL,
      max_tokens: 32000,
      output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: `${GUIDELINES}\n\nTarget language: ${LANGUAGE_NAMES[language]}.`,
      messages: [{ role: "user", content: JSON.stringify(input) }],
    })
    .finalMessage();
  if (message.stop_reason !== "end_turn") {
    throw new Error(`${language}: stopped with ${message.stop_reason}`);
  }
  const text = message.content.find((b) => b.type === "text")?.text ?? "";
  return (JSON.parse(text) as { translations: { fdcId: number; name: string }[] }).translations;
}

async function fillLanguage(
  language: TranslatedLanguage,
  seed: readonly ProductSeed[],
  limit: number,
): Promise<void> {
  const names = await readNameMap(language);
  const todo = untranslated(seed, names).slice(0, limit);
  console.log(`${language}: ${todo.length} names to translate`);
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    try {
      Object.assign(names, acceptTranslations(batch, await translateBatch(language, batch)));
      await writeNameMap(language, names);
    } catch (error) {
      // A failed batch stays untranslated and is picked up by the next run.
      console.error(`${language}: batch at ${i} failed: ${(error as Error).message}`);
    }
  }
  console.log(`${language}: ${untranslated(seed, names).length} of ${seed.length} still missing`);
}

const { values } = parseArgs({
  options: { languages: { type: "string" }, limit: { type: "string" } },
});
const languages = (values.languages?.split(",") ?? TRANSLATED_LANGUAGES).map((l) => l.trim());
const unknown = languages.filter((l) => !(TRANSLATED_LANGUAGES as readonly string[]).includes(l));
if (unknown.length) throw new Error(`Unknown languages: ${unknown.join(", ")}`);
if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
const limit = values.limit ? Number(values.limit) : Number.POSITIVE_INFINITY;

const seed = await readProductSeed();
await Promise.all(
  (languages as TranslatedLanguage[]).map((language) => fillLanguage(language, seed, limit)),
);
