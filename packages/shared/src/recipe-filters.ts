import { z } from "zod";
import { ALLERGIES, type Allergy, DIET_TYPES, type DietType } from "./health.js";
import { RECIPE_LIMITS } from "./recipe.js";

/**
 * Filters for a list of Recipes (the Catalog and Personal Recipes). They combine with AND:
 * a Recipe is listed only when it passes every filter that is set.
 */
export type RecipeFilters = {
  /** The Recipe has every one of these tags (tags are lower case, like `recipeInputSchema`'s). */
  tags: string[];
  /** The Recipe's cuisine is one of these (case-insensitive). */
  cuisines: string[];
  /** Total time (or prep plus cook time) is at most this; Recipes with no time are left out. */
  maxMinutes: number | null;
  /**
   * Every Ingredient is a Product that fits this diet (ADR 0040). The same values as the
   * Health Profile's diet type; "omnivore" filters nothing.
   */
  diet: DietType | null;
  /** No Ingredient is a Product that contains any of these (ADR 0040). Health Profile values. */
  allergens: Allergy[];
};

export const NO_RECIPE_FILTERS: RecipeFilters = {
  tags: [],
  cuisines: [],
  maxMinutes: null,
  diet: null,
  allergens: [],
};

export const MAX_FILTER_MINUTES = 24 * 60;
const MAX_REPEATED = 20;

/** A query parameter given once (a string) or repeated (an array), as Hono hands it over. */
const repeated = <T extends z.ZodType>(item: T) =>
  z
    .union([item, z.array(item).max(MAX_REPEATED)])
    .optional()
    .transform((v): z.output<T>[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]));

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * Filters as query parameters: `tag` and `cuisine` and `allergen` may repeat, e.g.
 * `?tag=quick&cuisine=Italian&maxMinutes=30&diet=vegan&allergen=gluten&allergen=milk`.
 * Other parameters (paging, search) pass through untouched.
 */
export const recipeFiltersQuerySchema = z
  .object({
    tag: repeated(text(RECIPE_LIMITS.tag).toLowerCase()),
    cuisine: repeated(text(RECIPE_LIMITS.cuisine)),
    maxMinutes: z.coerce.number().int().min(1).max(MAX_FILTER_MINUTES).optional(),
    diet: z.enum(DIET_TYPES).optional(),
    allergen: repeated(z.enum(ALLERGIES)),
  })
  .transform(
    (q): RecipeFilters => ({
      tags: [...new Set(q.tag)],
      cuisines: unique(q.cuisine),
      maxMinutes: q.maxMinutes ?? null,
      diet: q.diet ?? null,
      allergens: [...new Set(q.allergen)],
    }),
  );

/** The query parameters for `filters`; empty filters add none. */
export function recipeFiltersQuery(filters: RecipeFilters): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  if (filters.tags.length) query.tag = filters.tags;
  if (filters.cuisines.length) query.cuisine = filters.cuisines;
  if (filters.maxMinutes !== null) query.maxMinutes = String(filters.maxMinutes);
  if (filters.diet !== null) query.diet = filters.diet;
  if (filters.allergens.length) query.allergen = filters.allergens;
  return query;
}

/** How many filters are set, counting each tag, cuisine and allergen. */
export function activeFilterCount(filters: RecipeFilters): number {
  return (
    filters.tags.length +
    filters.cuisines.length +
    (filters.maxMinutes !== null ? 1 : 0) +
    (filters.diet !== null && filters.diet !== "omnivore" ? 1 : 0) +
    filters.allergens.length
  );
}

/** Diets of Products a Recipe may use to fit `diet`: a vegetarian Recipe may use vegan Products. */
export function dietsWithin(diet: DietType): DietType[] {
  // DIET_TYPES runs from the least to the most restrictive.
  return DIET_TYPES.slice(DIET_TYPES.indexOf(diet));
}

/** The parts of a Health Profile that restrict which Recipes the user can eat. */
export type DietaryRestrictions = { dietType: DietType | null; allergies: Allergy[] };

/**
 * The filters a Health Profile asks for (ADR 0048): its diet type and allergies. No Health
 * Profile (no consent), an omnivore or one left empty filters nothing.
 */
export function healthProfileFilters(
  profile: DietaryRestrictions | null | undefined,
): RecipeFilters {
  return withHealthProfile(NO_RECIPE_FILTERS, profile);
}

/**
 * `filters` plus the Health Profile's diet type and allergies: the stricter of the two diets and
 * every allergen of both, so a filter the user picks never lets through what the profile rules out.
 */
export function withHealthProfile(
  filters: RecipeFilters,
  profile: DietaryRestrictions | null | undefined,
): RecipeFilters {
  if (!profile) return filters;
  // DIET_TYPES runs from the least to the most restrictive.
  const strictest = [filters.diet, profile.dietType].reduce<DietType | null>(
    (a, b) => (b !== null && (a === null || DIET_TYPES.indexOf(b) > DIET_TYPES.indexOf(a)) ? b : a),
    null,
  );
  return {
    ...filters,
    diet: strictest === "omnivore" ? filters.diet : strictest,
    allergens: [...new Set([...filters.allergens, ...profile.allergies])],
  };
}

/** A Product's diet and allergen facts (ADR 0040); null where the import hasn't derived them. */
export type ProductDietFacts = { diet: DietType | null; allergens: readonly Allergy[] | null };

/** Why an Ingredient breaks a diet or allergen filter. */
export type DietaryConflict =
  /** No Product, or its facts are not derived: the app can't vouch for it (ADR 0040). */
  | { kind: "unknown" }
  /** The Product doesn't fit the filter's diet. */
  | { kind: "diet"; diet: DietType }
  /** The Product contains these of the filter's allergens. */
  | { kind: "allergens"; allergens: Allergy[] };

/**
 * How an Ingredient's Product breaks the diet and allergen filters, by the same rule as
 * `recipeFiltersWhere` in the API; null when it passes them (or none is set).
 */
export function dietaryConflict(
  product: ProductDietFacts | null,
  filters: Pick<RecipeFilters, "diet" | "allergens">,
): DietaryConflict | null {
  const diet = filters.diet && filters.diet !== "omnivore" ? filters.diet : null;
  if (!diet && !filters.allergens.length) return null;
  if (!product) return { kind: "unknown" };
  if (diet) {
    if (product.diet === null) return { kind: "unknown" };
    if (!dietsWithin(diet).includes(product.diet)) return { kind: "diet", diet };
  }
  if (filters.allergens.length) {
    if (product.allergens === null) return { kind: "unknown" };
    const contained = filters.allergens.filter((a) => product.allergens?.includes(a));
    if (contained.length) return { kind: "allergens", allergens: contained };
  }
  return null;
}

/** Case-insensitive de-duplication that keeps the first spelling. */
function unique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const key = v.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
