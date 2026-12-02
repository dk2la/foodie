/**
 * Downloads the USDA FoodData Central Foundation and SR Legacy datasets and rewrites the
 * committed Products seed (seed/usda-products.json). USDA data is public domain (CC0).
 * Run by hand when a new FDC release is out: `pnpm --filter @foodie/db usda:curate`.
 */
import { writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { SEED_FILE } from "../products/seed.js";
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

const foods = (await Promise.all(DATASETS.map(download))).flat();
const products = curateUsdaFoods(foods);
// One Product per line keeps diffs readable when USDA publishes a new release.
await writeFile(SEED_FILE, `[\n${products.map((p) => JSON.stringify(p)).join(",\n")}\n]\n`);
console.log(`Wrote ${products.length} of ${foods.length} USDA foods to ${SEED_FILE.pathname}`);
