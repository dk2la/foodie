import { type Recipe, scaleIngredients } from "@foodie/shared";

type Ingredient = Recipe["ingredientGroups"][number]["ingredients"][number];

/**
 * The Ingredients a Step links, in the Step's order, with quantities rescaled to the
 * Servings the card shows. Ids the Recipe doesn't have are skipped.
 */
export function linkedIngredients(
  recipe: Pick<Recipe, "servings" | "ingredientGroups">,
  ingredientIds: readonly string[],
  servings: number,
): Ingredient[] {
  const byId = new Map(recipe.ingredientGroups.flatMap((g) => g.ingredients).map((i) => [i.id, i]));
  const linked = ingredientIds.flatMap((id) => byId.get(id) ?? []);
  return scaleIngredients(linked, recipe.servings, servings);
}

/** Seconds as a clock: "1:05", or "1:00:00" from an hour up. Fractions round up. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** The Source link shown short, e.g. "example.com". */
export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
