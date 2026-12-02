import type { Allergy, DietType, StoreSection } from "@foodie/shared";
import { dietFacts } from "./diet.js";
import type { UsdaFood, UsdaPortion } from "./usda.js";

/** What a Product tells shopping and unit conversion, derived from its USDA record. */
export interface ProductFacts {
  /** Weight of one piece in grams; null for Products not counted in pieces. */
  pieceWeightG: number | null;
  /** Grams per millilitre, from a USDA cup/spoon measure; null when USDA has none. */
  densityGPerMl: number | null;
  storeSection: StoreSection;
  /** Whether the Product is a Pantry Staple by default. */
  pantryStaple: boolean;
  /** The strictest diet the Product fits (ADR 0040); null when not derived yet. */
  diet: DietType | null;
  /** Allergens the Product contains or may contain (ADR 0040); null when not derived yet. */
  allergens: Allergy[] | null;
}

/**
 * Derives a Product's per-piece weight and density from USDA household measures, and its
 * Store Section, Pantry Staple default, diet and allergens from the USDA category and name. `sameName` are
 * the USDA foods the curation dropped in favour of `food` (e.g. the SR Legacy "Garlic, raw"
 * behind the Foundation one): their measures fill in what `food` lacks.
 */
export function productFacts(food: UsdaFood, sameName: readonly UsdaFood[] = []): ProductFacts {
  const measures = [food, ...sameName].flatMap((f) => (f.foodPortions ?? []).flatMap(measure));
  const name = food.description.trim().toLowerCase();
  const category = food.foodCategory?.description ?? "";
  return {
    pieceWeightG: pieceWeight(measures),
    densityGPerMl: density(measures),
    storeSection: storeSection(name, category),
    pantryStaple: isPantryStaple(name, category),
    ...dietFacts(name, category),
  };
}

/** A portion as one lower-case measure text and the grams of one such measure. */
interface Measure {
  text: string;
  grams: number;
}

function measure(portion: UsdaPortion): Measure[] {
  const amount = portion.amount ?? 1;
  const grams = portion.gramWeight;
  if (!(amount > 0) || typeof grams !== "number" || !(grams > 0)) return [];
  // SR Legacy keeps the measure in the modifier; Foundation names it in the unit.
  const unit = portion.measureUnit?.name ?? "undetermined";
  const text = [unit === "undetermined" ? "" : unit, portion.modifier ?? ""]
    .join(" ")
    .trim()
    .toLowerCase();
  return text ? [{ text, grams: grams / amount }] : [];
}

/** Measures that are a weight, a volume, a serving or a part of a piece, not a whole piece. */
const NOT_A_PIECE =
  /\b(cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|fl|lbs?|g|grams?|ml|milliliters?|liters?|quarts?|pints?|gallons?|cubic|serving|nlea|racc|portion|wedges?|pieces?|strips?|rings?|sections|chopped|sliced|diced|cubes|crumbs|mashed|drained|package|can|container|envelope|box|pat|stick|dash|pinch|half|leaf|leaves|sprigs?|bunch|rack|roast|crust|unit|bird|back|neck|giblets|yield|order)\b/;

/** Lower ranks win: a medium piece, then an unsized one (a clove, a fruit), then sizes, then a slice. */
function pieceRank(text: string): number | null {
  if (/\bslices?\b/.test(text)) return 5;
  if (NOT_A_PIECE.test(text)) return null;
  if (/\bmedium\b/.test(text)) return 0;
  if (/\b(extra|jumbo|mini)\b/.test(text)) return 4;
  if (/\blarge\b/.test(text)) return 2;
  if (/\bsmall\b/.test(text)) return 3;
  return 1;
}

function pieceWeight(measures: Measure[]): number | null {
  let best: { rank: number; grams: number } | null = null;
  for (const { text, grams } of measures) {
    const rank = pieceRank(text);
    if (rank !== null && (!best || rank < best.rank)) best = { rank, grams };
  }
  return best ? round(best.grams, 1) : null;
}

/** Plain US volume measures in millilitres. */
const VOLUME_ML: Record<string, number> = {
  gallon: 3785.41,
  quart: 946.353,
  pint: 473.176,
  cup: 236.588,
  "fl oz": 29.574,
  tbsp: 14.787,
  tablespoon: 14.787,
  tsp: 4.929,
  teaspoon: 4.929,
  liter: 1000,
  milliliter: 1,
  ml: 1,
};

/** The largest plain volume measure is the most precise; "cup, chopped" says nothing of density. */
function density(measures: Measure[]): number | null {
  let best: { ml: number; grams: number } | null = null;
  for (const { text, grams } of measures) {
    const ml = VOLUME_ML[text];
    if (ml && (!best || ml > best.ml)) best = { ml, grams };
  }
  return best ? round(best.grams / best.ml, 3) : null;
}

/** USDA category → Store Section, before the name rules in `storeSection`. */
const SECTION_BY_CATEGORY: Record<string, StoreSection> = {
  "Vegetables and Vegetable Products": "produce",
  "Fruits and Fruit Juices": "produce",
  "Baked Products": "bakery",
  "Beef Products": "meat",
  "Pork Products": "meat",
  "Poultry Products": "meat",
  "Lamb, Veal, and Game Products": "meat",
  "Sausages and Luncheon Meats": "meat",
  "Finfish and Shellfish Products": "fish",
  "Dairy and Egg Products": "dairy",
  "Cereal Grains and Pasta": "grains",
  "Legumes and Legume Products": "grains",
  "Soups, Sauces, and Gravies": "condiments",
  "Fats and Oils": "condiments",
  "Spices and Herbs": "spices",
  "Nut and Seed Products": "nuts",
  Sweets: "sweets",
  Snacks: "sweets",
  Beverages: "drinks",
};

/** Name rules that override the category, first match wins; some apply to one category only. */
const SECTION_BY_NAME: [RegExp, StoreSection, category?: string][] = [
  [/\bfrozen\b|^ice creams?\b/, "frozen"],
  [/\bcanned\b|^soups?\b/, "canned"],
  [/^(lemon|lime) juice\b/, "produce"],
  [/\bjuices?\b/, "drinks"],
  [
    /^(wheat flour|flour|cornmeal|cornstarch|leavening agents|yeast|sugars?\b|cocoa|baking chocolate|shortening)/,
    "baking",
  ],
  [/^(margarine|butter)\b/, "dairy"],
  [/^vinegar\b|^soy sauce\b/, "condiments"],
  [/^tofu\b/, "produce"],
  [/\bfresh\b/, "produce", "Spices and Herbs"],
  [/^(raisins|prunes|dates)\b|\bdried\b/, "nuts", "Fruits and Fruit Juices"],
];

function storeSection(name: string, category: string): StoreSection {
  if (category === "Beverages") return "drinks";
  for (const [pattern, section, onlyIn] of SECTION_BY_NAME) {
    if ((!onlyIn || onlyIn === category) && pattern.test(name)) return section;
  }
  return SECTION_BY_CATEGORY[category] ?? "other";
}

/** Salt, pepper, dried spices and herbs, vinegar, cooking oil, sugar, plain flour, leavening, soy sauce. */
const PANTRY_STAPLE =
  /^(salt\b|vinegar\b|oil,|sugars?,|wheat flour, white, all-purpose|flour, wheat, all-purpose|leavening agents|cornstarch|soy sauce)/;

function isPantryStaple(name: string, category: string): boolean {
  if (category === "Spices and Herbs") return !/\bfresh\b/.test(name);
  return PANTRY_STAPLE.test(name);
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
