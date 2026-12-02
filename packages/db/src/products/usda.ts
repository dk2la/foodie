/** The subset of a USDA FoodData Central JSON food record that the import reads. */
export interface UsdaFood {
  fdcId: number;
  description: string;
  dataType: string;
  foodCategory?: { description: string } | null;
  foodNutrients: { nutrient: { id: number }; amount?: number | null }[];
  foodPortions?: UsdaPortion[] | null;
}

/**
 * A household measure with its weight, e.g. SR Legacy `1 × "medium (2-1/2" dia)" = 110 g`
 * (unit "undetermined", the measure is in the modifier) or Foundation `1 × Onion = 143 g`.
 */
export interface UsdaPortion {
  amount?: number | null;
  modifier?: string | null;
  measureUnit?: { name: string } | null;
  gramWeight?: number | null;
}

export type ProductSource = "foundation" | "sr_legacy";

/** A Product as stored in the committed seed file. Nutrition is per 100 g. */
export interface ProductSeed {
  fdcId: number;
  name: string;
  source: ProductSource;
  caloriesPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
}

/** USDA nutrient ids, in order of preference for each value. */
const NUTRIENTS = {
  calories: [1008, 2047, 2048], // Energy kcal, Atwater General, Atwater Specific
  protein: [1003],
  fat: [1004, 1085], // Total lipid, Total fat (NLEA)
  carbs: [1005, 1050], // Carbohydrate by difference, by summation
} as const;

/** Categories that are ready meals or special products rather than cooking ingredients. */
const EXCLUDED_CATEGORIES = new Set([
  "American Indian/Alaska Native Foods",
  "Baby Foods",
  "Breakfast Cereals",
  "Fast Foods",
  "Meals, Entrees, and Side Dishes",
  "Restaurant Foods",
]);

const SOURCES: Record<string, ProductSource> = {
  Foundation: "foundation",
  "SR Legacy": "sr_legacy",
};

/** SR Legacy writes brand names in capitals, e.g. "Sauce, barbecue, KRAFT, original". */
const BRAND = /\b[A-Z]{3,}\b/;

const round2 = (n: number) => Math.round(n * 100) / 100;

function pick(food: UsdaFood, ids: readonly number[]): number | undefined {
  for (const id of ids) {
    const amount = food.foodNutrients.find((n) => n.nutrient.id === id)?.amount;
    if (typeof amount === "number" && Number.isFinite(amount)) return round2(amount);
  }
  return undefined;
}

/**
 * Picks the USDA foods that become Products: Foundation and SR Legacy foods that are
 * cooking ingredients and have calories, protein, fat and carbohydrates.
 */
export function curateUsdaFoods(foods: Iterable<UsdaFood>): ProductSeed[] {
  const byName = new Map<string, ProductSeed>();
  for (const food of foods) {
    const source = SOURCES[food.dataType];
    if (!source) continue;
    if (EXCLUDED_CATEGORIES.has(food.foodCategory?.description ?? "")) continue;
    const name = food.description.trim();
    if (BRAND.test(name.replace(/\bUSDA\b/g, ""))) continue;
    const caloriesPer100g = pick(food, NUTRIENTS.calories);
    const proteinPer100g = pick(food, NUTRIENTS.protein);
    const fatPer100g = pick(food, NUTRIENTS.fat);
    const carbsPer100g = pick(food, NUTRIENTS.carbs);
    if (
      caloriesPer100g === undefined ||
      proteinPer100g === undefined ||
      fatPer100g === undefined ||
      carbsPer100g === undefined
    ) {
      continue;
    }
    const product: ProductSeed = {
      fdcId: food.fdcId,
      name,
      source,
      caloriesPer100g,
      proteinPer100g,
      fatPer100g,
      carbsPer100g,
    };
    const key = name.toLowerCase();
    const kept = byName.get(key);
    if (!kept || preferred(product, kept)) byName.set(key, product);
  }
  return [...byName.values()].sort((a, b) => a.fdcId - b.fdcId);
}

/** Foundation is newer, analytical data; otherwise the older (lower) FDC id wins. */
function preferred(a: ProductSeed, b: ProductSeed): boolean {
  if (a.source !== b.source) return a.source === "foundation";
  return a.fdcId < b.fdcId;
}
