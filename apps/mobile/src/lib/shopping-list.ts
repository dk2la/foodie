import type { DateRange, ShoppingList } from "@foodie/shared";
import { useMutation, useMutationState, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { queryClient, registerOfflineMutation } from "./offline";
import { type Checkmark, withCheckmarks, withPantryStaple } from "./shopping-items";

// The Household's Shopping List (ADR 0051). The last one loaded stays in the persisted query cache,
// so it can be viewed offline; building it needs a connection. Bought checkmarks work offline:
// queued, shown at once, kept across restarts and sent when the connection returns (ADR 0053).
// Pantry Staple marks work offline too (ADR 0054).

const CHECK_ITEM = ["shopping-list", "check"];

registerOfflineMutation<Checkmark, { bought: boolean } | null>(queryClient, CHECK_ITEM, {
  mutationFn: async ({ id, bought, changedAt }) => {
    const res = await api["shopping-list"].items[":id"].bought.$put({
      param: { id },
      json: { bought, changedAt },
    });
    // The list was built again meanwhile (e.g. on another device): nothing left to check.
    if (res.status === 404) return null;
    if (res.status !== 200) throw new Error(`Saving a checkmark failed with HTTP ${res.status}`);
    return res.json();
  },
  onSuccess: (saved, { id }) => {
    // Show what won (a later edit from another device may have), before the queued one goes away.
    if (saved) {
      queryClient.setQueriesData<ShoppingList | null>({ queryKey: listKey() }, (list) =>
        list ? withCheckmarks(list, [{ id, bought: saved.bought, changedAt: "" }]) : list,
      );
    }
    // Reload once the last queued checkmark is sent (this one still counts), so a reload doesn't
    // undo checkmarks shown ahead of the server.
    if (queryClient.isMutating({ mutationKey: CHECK_ITEM }) <= 1) {
      void queryClient.invalidateQueries({ queryKey: listKey() });
    }
  },
});

/** Product names are in the UI language, so each language has its own copy. */
const listKey = (language?: string) => (language ? ["shopping-list", language] : ["shopping-list"]);

/**
 * The stored Shopping List, with checkmarks not sent yet already applied; null until the
 * Household builds one.
 */
export function useShoppingList() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const saved = useQuery({
    queryKey: listKey(language),
    queryFn: async (): Promise<ShoppingList | null> => {
      const res = await api["shopping-list"].$get({}, { headers: { "Accept-Language": language } });
      if (res.status !== 200) {
        throw new Error(`Loading the Shopping List failed with HTTP ${res.status}`);
      }
      return (await res.json()).shoppingList;
    },
  });
  const checkmarks = useMutationState({
    filters: { mutationKey: CHECK_ITEM, status: "pending" },
    select: (mutation) => mutation.state.variables as Checkmark,
  });
  return { ...saved, data: saved.data && withCheckmarks(saved.data, checkmarks) };
}

/** Checks a Shopping Item off as bought or unchecks it, also offline; the latest tap wins. */
export function useCheckShoppingItem() {
  const { mutate } = useMutation<{ bought: boolean } | null, Error, Checkmark>({
    mutationKey: CHECK_ITEM,
  });
  return (id: string, bought: boolean) =>
    mutate({ id, bought, changedAt: new Date().toISOString() });
}

const SET_PANTRY_STAPLE = ["shopping-list", "pantry-staple"];

type PantryStapleInput = { productId: string; pantryStaple: boolean; changedAt: string };

registerOfflineMutation<PantryStapleInput>(queryClient, SET_PANTRY_STAPLE, {
  mutationFn: async ({ productId, ...edit }) => {
    const res = await api["pantry-staples"][":productId"].$put({
      param: { productId },
      json: edit,
    });
    // The Product is gone: nothing to mark.
    if (res.status === 404) return;
    if (res.status !== 200) {
      throw new Error(`Marking a Pantry Staple failed with HTTP ${res.status}`);
    }
  },
  onSuccess: () => {
    // Reload once the last queued mark is sent, so a reload doesn't undo marks not sent yet.
    if (queryClient.isMutating({ mutationKey: SET_PANTRY_STAPLE }) <= 1) {
      void queryClient.invalidateQueries({ queryKey: listKey() });
    }
  },
});

/**
 * Marks or unmarks a Product as the Household's Pantry Staple (ADR 0054). Shows at once, also
 * while offline, and is sent once the device is online; the latest mark on any device wins.
 */
export function useSetPantryStaple() {
  const { mutate } = useMutation<unknown, Error, PantryStapleInput>({
    mutationKey: SET_PANTRY_STAPLE,
  });
  return (productId: string, pantryStaple: boolean) => {
    for (const [key, list] of queryClient.getQueriesData<ShoppingList | null>({
      queryKey: listKey(),
    })) {
      queryClient.setQueryData(key, withPantryStaple(list, productId, pantryStaple));
    }
    mutate({ productId, pantryStaple, changedAt: new Date().toISOString() });
  };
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
