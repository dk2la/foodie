/**
 * Downloads the USDA FoodData Central Foundation and SR Legacy datasets and rewrites the
 * committed Products seed (seed/usda-products.json) and its facts (seed/product-facts.json:
 * per-piece weight, density, Store Section, Pantry Staple default). USDA data is public
 * domain (CC0). Run by hand when a new FDC release is out or the facts rules change:
 * `pnpm --filter @foodie/db usda:curate`.
 */
import { writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { productFacts } from "../products/facts.js";
import { FACTS_FILE, type ProductFactsSeed, SEED_FILE } from "../products/seed.js";
import { curateUsdaFoods, type UsdaFood } from "../products/usda.js";

const DATASETS = [
  {
    url: "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_json_2026-10-29.zip",
    key: "FoundationFoods",
  },
  {
    url: "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip",
    key: "SRLegacyFoods",
  },
];

async function download({ url, key }: (typeof DATASETS)[number]): Promise<UsdaFood[]> {
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const json = Object.entries(files).find(([name]) => name.endsWith(".json"))?.[1];
  if (!json) throw new Error(`${url}: no JSON file in the archive`);
  const foods = JSON.parse(new TextDecoder().decode(json))[key];
  if (!Array.isArray(foods)) throw new Error(`${url}: no "${key}" array`);
  return foods;
}

/** One record per line keeps diffs readable when USDA publishes a new release. */
const jsonLines = (rows: readonly unknown[]) =>
  `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`;

const foods = (await Promise.all(DATASETS.map(download))).flat();
const products = curateUsdaFoods(foods);
const foodsByName = new Map<string, UsdaFood[]>();
for (const f of foods) {
  const key = f.description.trim().toLowerCase();
  foodsByName.set(key, [...(foodsByName.get(key) ?? []), f]);
}
const facts = products.map((p): ProductFactsSeed => {
  const sameName = foodsByName.get(p.name.toLowerCase()) ?? [];
  const food = sameName.find((f) => f.fdcId === p.fdcId);
  if (!food) throw new Error(`FDC ${p.fdcId}: curated but not downloaded`);
  const others = sameName.filter((f) => f !== food);
  return { fdcId: p.fdcId, ...productFacts(food, others) };
});
await writeFile(SEED_FILE, jsonLines(products));
await writeFile(FACTS_FILE, jsonLines(facts));
console.log(`Wrote ${products.length} of ${foods.length} USDA foods to ${SEED_FILE.pathname}`);
console.log(`Wrote their facts to ${FACTS_FILE.pathname}`);
