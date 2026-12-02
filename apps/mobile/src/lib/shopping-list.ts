import type { DateRange, ShoppingList } from "@foodie/shared";
import { useMutation, useMutationState, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { queryClient, registerOfflineMutation } from "./offline";
import {
  type Checkmark,
  type ManualEdit,
  withCheckmarks,
  withManualEdits,
  withPantryStaple,
} from "./shopping-items";

// The Household's Shopping List (ADR 0051). The last one loaded stays in the persisted query cache,
// so it can be viewed offline; building it needs a connection. Bought checkmarks work offline:
// queued, shown at once, kept across restarts and sent when the connection returns (ADR 0053).
// Pantry Staple marks (ADR 0056) and manual items (ADR 0062) work offline too.

const CHECK_ITEM = ["shopping-list", "check"];

/** Checkmarks and manual item edits go in one queue, so a manual item is added before it's checked. */
const SHOPPING_ITEMS_SCOPE = "shopping-items";

registerOfflineMutation<Checkmark, { bought: boolean } | null>(queryClient, CHECK_ITEM, {
  scope: SHOPPING_ITEMS_SCOPE,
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
 * Reloads the cached Shopping List after a Meal Plan edit reached the server, which rebuilds the
 * list when the edit falls in its range (ADR 0063). Queued checkmarks stay applied on top.
 */
export function refreshShoppingList() {
  void queryClient.invalidateQueries({ queryKey: listKey() });
}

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
  const manualEdits = useMutationState({
    filters: { mutationKey: EDIT_MANUAL_ITEM, status: "pending" },
    select: (mutation) => mutation.state.variables as ManualEdit,
  });
  return {
    ...saved,
    data: saved.data && withCheckmarks(withManualEdits(saved.data, manualEdits), checkmarks),
  };
}

const EDIT_MANUAL_ITEM = ["shopping-list", "manual"];

registerOfflineMutation<ManualEdit>(queryClient, EDIT_MANUAL_ITEM, {
  scope: SHOPPING_ITEMS_SCOPE,
  mutationFn: async (edit) => {
    const res =
      edit.type === "add"
        ? await api["shopping-list"].items.$post({ json: edit })
        : edit.type === "rename"
          ? await api["shopping-list"].items[":id"].$patch({
              param: { id: edit.id },
              json: { name: edit.name, changedAt: edit.changedAt },
            })
          : await api["shopping-list"].items[":id"].$delete({ param: { id: edit.id } });
    // No list, or the item was removed meanwhile (e.g. on another device): nothing to do.
    if (res.status === 404) return;
    if (!res.ok) throw new Error(`Saving a manual item failed with HTTP ${res.status}`);
  },
  onSuccess: (_, edit) => {
    // Keep showing the edit until the reload, after the queued one goes away.
    queryClient.setQueriesData<ShoppingList | null>({ queryKey: listKey() }, (list) =>
      list ? withManualEdits(list, [edit]) : list,
    );
    if (queryClient.isMutating({ mutationKey: EDIT_MANUAL_ITEM }) <= 1) {
      void queryClient.invalidateQueries({ queryKey: listKey() });
    }
  },
});

/**
 * Adds, renames and removes the user's own Shopping Items (ADR 0062), also offline: each shows at
 * once and is sent in order once the device is online. Building the list again keeps them.
 */
export function useManualItems() {
  const { mutate } = useMutation<unknown, Error, ManualEdit>({ mutationKey: EDIT_MANUAL_ITEM });
  const changedAt = () => new Date().toISOString();
  return {
    add: (name: string) =>
      mutate({ type: "add", id: Crypto.randomUUID(), name: name.trim(), changedAt: changedAt() }),
    rename: (id: string, name: string) =>
      mutate({ type: "rename", id, name: name.trim(), changedAt: changedAt() }),
    remove: (id: string) => mutate({ type: "remove", id }),
  };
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
 * Marks or unmarks a Product as the Household's Pantry Staple (ADR 0056). Shows at once, also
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
