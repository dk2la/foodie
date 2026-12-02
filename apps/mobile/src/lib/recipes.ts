import {
  type Language,
  type RecipeFilters,
  type RecipeInput,
  type RecipeSummary,
  recipeFiltersQuery,
} from "@foodie/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";

/** Lists of Personal Recipes, one per set of filters: `["recipes", "list", query]`. */
const LISTS = ["recipes", "list"] as const;

/** The Household's Personal Recipes passing `filters`, newest first. */
export function useRecipes(filters: RecipeFilters) {
  const query = recipeFiltersQuery(filters);
  return useQuery({
    queryKey: [...LISTS, query],
    // Keep showing the last list while a changed filter loads.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await api.recipes.$get({ query });
      if (res.status !== 200) throw new Error(`Loading recipes failed with HTTP ${res.status}`);
      return (await res.json()).recipes;
    },
  });
}

/** Tags and cuisines of the Household's Personal Recipes, to offer in the filter sheet. */
export function useRecipeFacets() {
  return useQuery({
    queryKey: ["recipes", "facets"],
    queryFn: async () => {
      const res = await api.recipes.facets.$get();
      if (res.status !== 200) throw new Error(`Loading filters failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}

/** After a Personal Recipe changes: its lists and the filter options are stale. */
function invalidateLists(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: LISTS });
  void queryClient.invalidateQueries({ queryKey: ["recipes", "facets"] });
}

/** A Recipe with its Products named in the UI language. */
export function useRecipe(id: string) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useQuery({
    queryKey: ["recipes", id, language],
    queryFn: async () => {
      const res = await api.recipes[":id"].$get(
        { param: { id } },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) throw new Error(`Loading the recipe failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}

export function useCreateRecipe() {
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMutation({
    mutationFn: async (input: RecipeInput) => {
      const res = await api.recipes.$post(
        { json: input },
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

export function useUpdateRecipe(id: string) {
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMutation({
    mutationFn: async (input: RecipeInput) => {
      const res = await api.recipes[":id"].$put(
        { param: { id }, json: input },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) throw new Error(`Saving the recipe failed with HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: (recipe) => {
      // Copies cached in other UI languages are stale now.
      queryClient.removeQueries({ queryKey: ["recipes", recipe.id] });
      queryClient.setQueryData(["recipes", recipe.id, language], recipe);
      invalidateLists(queryClient);
    },
  });
}

export function useDeleteRecipe(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { status }: { status: number } = await api.recipes[":id"].$delete({ param: { id } });
      // 404: already gone, which is what the user wanted.
      if (status !== 204 && status !== 404) {
        throw new Error(`Deleting the recipe failed with HTTP ${status}`);
      }
    },
    onSuccess: () => {
      queryClient.setQueriesData<RecipeSummary[]>({ queryKey: LISTS }, (list) =>
        list?.filter((r) => r.id !== id),
      );
      invalidateLists(queryClient);
    },
  });
}

/**
 * Translates the Recipe (Pro) into a new Personal Recipe. Never queued offline: the caller
 * checks the connection first. A 403 `pro_required` shows the paywall in the API client.
 */
export function useTranslateRecipe(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (language: Language) => {
      const res = await api.recipes[":id"].translation.$post({ param: { id }, json: { language } });
      if (res.status !== 201)
        throw new Error(`Translating the recipe failed with HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: (recipe) => {
      queryClient.setQueryData(["recipes", recipe.id], recipe);
      invalidateLists(queryClient);
    },
  });
}

/** Products matching what the user typed, named in the UI language where the database has it. */
export function useProductSearch(query: string, language: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["products", "search", language, q],
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await api.products.search.$get({ query: { q, lang: language, limit: "8" } });
      if (!res.ok) throw new Error(`Product search failed with HTTP ${res.status}`);
      return (await res.json()).products;
    },
  });
}
