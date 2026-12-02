import type { RecipeSummary } from "@foodie/shared";
import { useMutation, useMutationState, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { applyFavoriteToggles, type FavoriteToggle } from "./favorite-toggles";
import { queryClient, registerOfflineMutation } from "./offline";

// Favorites: Catalog Recipes the Household marked (ADR 0038). Toggling works offline: the toggle
// is queued, shown at once and sent when the connection returns (ADR 0015).

const TOGGLE_FAVORITE = ["favorites", "toggle"];

registerOfflineMutation<FavoriteToggle, { favorite: boolean }>(queryClient, TOGGLE_FAVORITE, {
  mutationFn: async ({ recipe, favorite, changedAt }) => {
    const res = await api.favorites[":recipeId"].$put({
      param: { recipeId: recipe.id },
      json: { favorite, changedAt },
    });
    if (res.status !== 200) throw new Error(`Saving the favorite failed with HTTP ${res.status}`);
    return res.json();
  },
  onSuccess: (_, toggle) => {
    // Keep the toggle shown until the list is reloaded, which may also bring another device's.
    queryClient.setQueriesData<RecipeSummary[]>({ queryKey: ["favorites", "list"] }, (list) =>
      applyFavoriteToggles(list, [toggle]),
    );
    void queryClient.invalidateQueries({ queryKey: ["favorites", "list"] });
  },
});

/** The Household's Favorites in the UI language, with toggles not sent yet already applied. */
export function useFavorites() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const saved = useQuery({
    queryKey: ["favorites", "list", language],
    queryFn: async () => {
      const res = await api.favorites.$get({}, { headers: { "Accept-Language": language } });
      if (res.status !== 200) throw new Error(`Loading favorites failed with HTTP ${res.status}`);
      return (await res.json()).recipes;
    },
  });
  const toggles = useMutationState({
    filters: { mutationKey: TOGGLE_FAVORITE, status: "pending" },
    select: (mutation) => mutation.state.variables as FavoriteToggle,
  });
  return { ...saved, data: applyFavoriteToggles(saved.data, toggles) };
}

/** Whether the Catalog Recipe is a Favorite, and a function that flips it (works offline). */
export function useFavorite(recipe: RecipeSummary) {
  const favorites = useFavorites();
  const { mutate } = useMutation<{ favorite: boolean }, Error, FavoriteToggle>({
    mutationKey: TOGGLE_FAVORITE,
  });
  const isFavorite = favorites.data?.some((r) => r.id === recipe.id) ?? false;
  const toggle = () =>
    mutate({
      // Only the summary: the whole Recipe would be saved with the queue for nothing.
      recipe: {
        id: recipe.id,
        title: recipe.title,
        servings: recipe.servings,
        prepMinutes: recipe.prepMinutes,
        cookMinutes: recipe.cookMinutes,
        totalMinutes: recipe.totalMinutes,
        photo: recipe.photo,
        createdAt: recipe.createdAt,
      },
      favorite: !isFavorite,
      changedAt: new Date().toISOString(),
    });
  return { isFavorite, toggle };
}
