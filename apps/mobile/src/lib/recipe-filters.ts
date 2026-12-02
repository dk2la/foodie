import type { Allergy, DietType, RecipeFilters } from "@foodie/shared";

/** One active filter as a removable chip above a recipe list. */
export type FilterChip =
  | { kind: "tag"; value: string }
  | { kind: "cuisine"; value: string }
  | { kind: "maxMinutes"; value: number }
  | { kind: "diet"; value: DietType }
  | { kind: "allergen"; value: Allergy };

/** Time limits offered in the filter sheet, in minutes. */
export const MAX_MINUTES_OPTIONS = [15, 30, 45, 60, 90] as const;

/** Diets offered in the filter sheet; "omnivore" would filter nothing. */
export const FILTER_DIETS = ["vegetarian", "pescatarian", "vegan"] as const satisfies DietType[];

/** The active filters as chips, in the order the sheet shows them. */
export function filterChips(filters: RecipeFilters): FilterChip[] {
  return [
    ...(filters.maxMinutes !== null
      ? [{ kind: "maxMinutes" as const, value: filters.maxMinutes }]
      : []),
    ...(filters.diet !== null && filters.diet !== "omnivore"
      ? [{ kind: "diet" as const, value: filters.diet }]
      : []),
    ...filters.allergens.map((value) => ({ kind: "allergen" as const, value })),
    ...filters.cuisines.map((value) => ({ kind: "cuisine" as const, value })),
    ...filters.tags.map((value) => ({ kind: "tag" as const, value })),
  ];
}

/** The filters without the one a chip stands for. */
export function withoutChip(filters: RecipeFilters, chip: FilterChip): RecipeFilters {
  switch (chip.kind) {
    case "tag":
      return { ...filters, tags: filters.tags.filter((t) => t !== chip.value) };
    case "cuisine":
      return { ...filters, cuisines: filters.cuisines.filter((c) => c !== chip.value) };
    case "maxMinutes":
      return { ...filters, maxMinutes: null };
    case "diet":
      return { ...filters, diet: null };
    case "allergen":
      return { ...filters, allergens: filters.allergens.filter((a) => a !== chip.value) };
  }
}
