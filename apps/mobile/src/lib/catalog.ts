import { NO_RECIPE_FILTERS, type RecipeFilters, recipeFiltersQuery } from "@foodie/shared";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";

/**
 * Catalog Recipes passing `filters` in the UI language, a page at a time (the API falls back
 * to English).
 */
export function useCatalog(filters: RecipeFilters = NO_RECIPE_FILTERS) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const query = recipeFiltersQuery(filters);
  return useInfiniteQuery({
    queryKey: ["catalog", language, query],
    initialPageParam: 0,
    // Keep showing the last list while a changed filter loads.
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const res = await api.catalog.$get(
        { query: { ...query, offset: String(pageParam) } },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) throw new Error(`Loading the catalog failed with HTTP ${res.status}`);
      return res.json();
    },
    getNextPageParam: (page) => page.nextOffset,
  });
}

/** A Catalog Recipe in the UI language. */
export function useCatalogRecipe(id: string) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useQuery({
    queryKey: ["catalog", "recipe", id, language],
    queryFn: async () => {
      const res = await api.catalog[":id"].$get(
        { param: { id } },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) throw new Error(`Loading the recipe failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}

/** Tags and cuisines of the Catalog, to offer in the filter sheet. */
export function useCatalogFacets() {
  return useQuery({
    queryKey: ["catalog", "facets"],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const res = await api.catalog.facets.$get();
      if (res.status !== 200) throw new Error(`Loading filters failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}
