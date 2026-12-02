import {
  activeFilterCount,
  type Language,
  NO_RECIPE_FILTERS,
  type Recipe,
  type RecipeFilters,
  type RecipeInput,
  type RecipeSummary,
  recipeFiltersQuery,
} from "@foodie/shared";
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { aiRefusal } from "./ai-errors";
import { api } from "./api";
import { type PhotoChange, photoPart } from "./recipe-photo";
import { apiUrl, session } from "./session";

/**
 * The Household's Personal Recipes, newest first; with a search query `q`, those matching it by
 * title or Product, title matches first; with `filters`, those passing them.
 */
export function useRecipes(query = "", filters: RecipeFilters = NO_RECIPE_FILTERS) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const q = query.trim();
  const filtered = activeFilterCount(filters) > 0;
  const filterQuery = recipeFiltersQuery(filters);
  return useQuery({
    // The full list keeps the key that mutations update in place.
    queryKey: q || filtered ? ["recipes", "search", language, q, filterQuery] : ["recipes"],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await api.recipes.$get(
        { query: { ...filterQuery, ...(q ? { q } : {}) } },
        { headers: { "Accept-Language": language } },
      );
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

/** Marks the list, every search or filter result and the filter options stale after a change. */
export function invalidateLists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ["recipes"], exact: true });
  void queryClient.invalidateQueries({ queryKey: ["recipes", "search"] });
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
      queryClient.setQueryData<RecipeSummary[]>(["recipes"], (list) =>
        list?.filter((r) => r.id !== id),
      );
      invalidateLists(queryClient);
    },
  });
}

/**
 * Applies the form's photo to a saved Recipe: uploads a picked photo (the API resizes it and
 * deletes the one it replaces) or removes the stored one.
 */
export function useSaveRecipePhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, change }: { id: string; change: PhotoChange }) => {
      if (change.kind === "none") return null;
      const res =
        change.kind === "upload"
          ? await session.fetch(`${apiUrl}/recipes/${id}/photo`, {
              method: "PUT",
              body: photoForm(change.uri, change.mimeType),
            })
          : await api.recipes[":id"].photo.$delete({ param: { id } });
      if (res.status !== 200) throw new Error(`Saving the photo failed with HTTP ${res.status}`);
      return (await res.json()) as Recipe;
    },
    onSuccess: (recipe) => {
      if (!recipe) return;
      queryClient.setQueryData(["recipes", recipe.id], recipe);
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
      if (res.status !== 201) {
        throw (
          aiRefusal(res.status) ??
          new Error(`Translating the recipe failed with HTTP ${res.status}`)
        );
      }
      return res.json();
    },
    onSuccess: (recipe) => {
      queryClient.setQueryData(["recipes", recipe.id], recipe);
      invalidateLists(queryClient);
    },
  });
}

function photoForm(uri: string, mimeType: string | null): FormData {
  const form = new FormData();
  // React Native uploads a file part given as { uri, name, type }.
  form.append("photo", photoPart(uri, mimeType) as unknown as Blob);
  return form;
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
