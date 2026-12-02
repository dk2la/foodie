import type { DateRange, ShoppingList } from "@foodie/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { queryClient } from "./offline";

// The Household's Shopping List (ADR 0045). The last one loaded stays in the persisted query cache,
// so it can be viewed offline; building it needs a connection.

/** Product names are in the UI language, so each language has its own copy. */
const listKey = (language?: string) => (language ? ["shopping-list", language] : ["shopping-list"]);

/** The stored Shopping List; null until the Household builds one. */
export function useShoppingList() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useQuery({
    queryKey: listKey(language),
    queryFn: async (): Promise<ShoppingList | null> => {
      const res = await api["shopping-list"].$get({}, { headers: { "Accept-Language": language } });
      if (res.status !== 200) {
        throw new Error(`Loading the Shopping List failed with HTTP ${res.status}`);
      }
      return (await res.json()).shoppingList;
    },
  });
}

/** Builds the Shopping List for the Planned Meals in a date range, replacing the stored one. */
export function useBuildShoppingList() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMutation({
    // Fail at once while offline instead of waiting: the user can retry.
    networkMode: "always",
    mutationFn: async (range: DateRange): Promise<ShoppingList> => {
      const res = await api["shopping-list"].$put(
        { json: range },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 200) {
        throw new Error(`Building the Shopping List failed with HTTP ${res.status}`);
      }
      return res.json();
    },
    onSuccess: (list) => {
      queryClient.setQueryData(listKey(language), list);
      // Copies in other languages are stale now.
      void queryClient.invalidateQueries({
        queryKey: listKey(),
        predicate: (q) => q.queryKey[1] !== language,
      });
    },
  });
}
