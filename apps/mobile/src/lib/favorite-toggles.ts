import type { RecipeSummary } from "@foodie/shared";

/** Marking or unmarking a Catalog Recipe as a Favorite, as queued on the device. */
export type FavoriteToggle = {
  /** Carried so a Favorite added offline shows in the list before the server knows it. */
  recipe: RecipeSummary;
  favorite: boolean;
  /** When the user toggled it; the server keeps the latest (ADR 0015). */
  changedAt: string;
};

/**
 * The Favorites list as the user expects it: the saved list with toggles not sent yet applied
 * in order (latest wins). New Favorites go first, as the server lists latest first.
 */
export function applyFavoriteToggles(
  saved: RecipeSummary[] | undefined,
  toggles: FavoriteToggle[],
): RecipeSummary[] | undefined {
  if (!toggles.length) return saved;
  let list: RecipeSummary[] = saved ?? [];
  for (const { recipe, favorite } of toggles) {
    list = list.filter((r) => r.id !== recipe.id);
    if (favorite) list = [recipe, ...list];
  }
  return list;
}
