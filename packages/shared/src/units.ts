export const UNITS = ["g", "kg", "ml", "l", "tsp", "tbsp", "pcs"] as const;
export type Unit = (typeof UNITS)[number];

export type Quantity = { amount: number; unit: Unit };

type Dimension = "mass" | "volume" | "count";

/** Each unit's dimension and size in that dimension's base unit (g, ml, pcs). */
const UNIT_SIZE: Record<Unit, { dimension: Dimension; base: number }> = {
  g: { dimension: "mass", base: 1 },
  kg: { dimension: "mass", base: 1000 },
  ml: { dimension: "volume", base: 1 },
  l: { dimension: "volume", base: 1000 },
  tsp: { dimension: "volume", base: 5 },
  tbsp: { dimension: "volume", base: 15 },
  pcs: { dimension: "count", base: 1 },
};

/** What a Product tells us for converting between mass, volume and pieces. */
export type ConversionFacts = {
  /** Weight of one piece in grams, e.g. 150 for a yellow onion. */
  pieceWeightG?: number | null;
  /** Density in grams per millilitre, e.g. 1.03 for milk. */
  densityGPerMl?: number | null;
};

export type ConversionFailure = "missing-density" | "missing-piece-weight";

export type ConversionResult =
  | { ok: true; quantity: Quantity }
  | { ok: false; reason: ConversionFailure };

/**
 * Converts a quantity to another unit. Mass, volume and pieces convert into each other only
 * through the Product's density and per-piece weight; without them the result says which
 * fact is missing instead of guessing. The amount is not rounded: use `roundForCooking` for display.
 */
export function convertQuantity(
  quantity: Quantity,
  to: Unit,
  facts: ConversionFacts = {},
): ConversionResult {
  const from = UNIT_SIZE[quantity.unit];
  const target = UNIT_SIZE[to];
  const inFromBase = quantity.amount * from.base;

  if (from.dimension === target.dimension) {
    return ok(inFromBase / target.base, to);
  }

  // Different dimensions: go through grams.
  const grams = toGrams(inFromBase, from.dimension, facts);
  if (typeof grams === "string") return { ok: false, reason: grams };
  const inTargetBase = fromGrams(grams, target.dimension, facts);
  if (typeof inTargetBase === "string") return { ok: false, reason: inTargetBase };
  return ok(inTargetBase / target.base, to);
}

function ok(amount: number, unit: Unit): ConversionResult {
  return { ok: true, quantity: { amount, unit } };
}

function toGrams(
  amount: number,
  dimension: Dimension,
  facts: ConversionFacts,
): number | ConversionFailure {
  if (dimension === "mass") return amount;
  if (dimension === "volume") {
    return isKnown(facts.densityGPerMl) ? amount * facts.densityGPerMl : "missing-density";
  }
  return isKnown(facts.pieceWeightG) ? amount * facts.pieceWeightG : "missing-piece-weight";
}

function fromGrams(
  grams: number,
  dimension: Dimension,
  facts: ConversionFacts,
): number | ConversionFailure {
  if (dimension === "mass") return grams;
  if (dimension === "volume") {
    return isKnown(facts.densityGPerMl) ? grams / facts.densityGPerMl : "missing-density";
  }
  return isKnown(facts.pieceWeightG) ? grams / facts.pieceWeightG : "missing-piece-weight";
}

function isKnown(fact: number | null | undefined): fact is number {
  return typeof fact === "number" && Number.isFinite(fact) && fact > 0;
}

/**
 * Rounds a quantity to a step a cook can measure: half-grams for pinches, 5 g for mid-size
 * amounts, quarter spoons, half pieces. A positive amount never rounds down to zero.
 */
export function roundForCooking(quantity: Quantity): Quantity {
  const { amount, unit } = quantity;
  if (amount === 0) return quantity;
  const step = cookingStep(amount, unit);
  const rounded = Math.max(step, Math.round(amount / step) * step);
  // Strip floating-point noise such as 0.35000000000000003.
  return { amount: Number(rounded.toFixed(2)), unit };
}

function cookingStep(amount: number, unit: Unit): number {
  switch (unit) {
    case "g":
    case "ml":
      if (amount < 10) return 0.5;
      if (amount < 100) return 1;
      if (amount < 1000) return 5;
      return 10;
    case "kg":
    case "l":
      return amount < 1 ? 0.05 : 0.1;
    case "tsp":
    case "tbsp":
      return 0.25;
    case "pcs":
      return amount < 10 ? 0.5 : 1;
  }
}
