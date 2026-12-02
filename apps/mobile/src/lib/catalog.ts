import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";

/**
 * Catalog Recipes in the UI language, a page at a time (the API falls back to English); with a
 * search query `q`, those matching it by title or Product, title matches first.
 */
export function useCatalog(query = "") {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const q = query.trim();
  return useInfiniteQuery({
    queryKey: ["catalog", language, q],
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const res = await api.catalog.$get(
        { query: { offset: String(pageParam), ...(q ? { q } : {}) } },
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
