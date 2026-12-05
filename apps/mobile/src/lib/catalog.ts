import {
  NO_RECIPE_FILTERS,
  type RecipeFilters,
  type RecipeInput,
  recipeFiltersQuery,
} from "@foodie/shared";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { invalidateLists } from "./recipes";

/**
 * Catalog Recipes in the UI language, a page at a time (the API falls back to English); with a
 * search query `q`, those matching it by title or Product, title matches first; with `filters`,
 * those passing them.
 */
export function useCatalog(query = "", filters: RecipeFilters = NO_RECIPE_FILTERS) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const q = query.trim();
  const filterQuery = recipeFiltersQuery(filters);
  return useInfiniteQuery({
    queryKey: ["catalog", language, q, filterQuery],
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const res = await api.catalog.$get(
        { query: { ...filterQuery, offset: String(pageParam), ...(q ? { q } : {}) } },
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

/**
 * Saves the edit form opened on a Catalog Recipe as a Fork: a new Personal Recipe of the
 * Household with the edited `input` that remembers the Catalog Recipe (ADR 0050). Nothing is
 * created until then. Needs a connection: the Fork's id comes from the server.
 */
export function useForkRecipe(catalogRecipeId: string) {
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: RecipeInput) => {
      const res = await api.catalog[":id"].fork.$post(
        { param: { id: catalogRecipeId }, json: input },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 201) throw new Error(`Saving the recipe failed with HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: (recipe) => {
      queryClient.setQueryData(["recipes", recipe.id, language], recipe);
      invalidateLists(queryClient);
    },
  });
}
