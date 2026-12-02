import { clampServings } from "./recipe-card";

/**
 * The Servings Cooking Mode starts with: what the card passed in its route param, else the
 * Recipe's own.
 */
export function servingsFromParam(param: string | undefined, recipeServings: number): number {
  const value = param ? Number(param) : Number.NaN;
  return Number.isFinite(value) ? clampServings(value) : recipeServings;
}
