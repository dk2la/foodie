import type { ImportDraftSummary, RecipeInput } from "@foodie/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { siteImportOutcome } from "./import-draft";

// Import needs a connection: these mutations are never queued offline (`networkMode: "always"`);
// screens check `onlineManager` first and say so.

/** Import Drafts awaiting review, newest first; listed until confirmed or discarded. */
export function useImportDrafts() {
  return useQuery({
    queryKey: ["import-drafts"],
    queryFn: async () => {
      const res = await api.imports.drafts.$get();
      if (!res.ok) throw new Error(`Loading import drafts failed with HTTP ${res.status}`);
      return (await res.json()).drafts;
    },
  });
}

export function useImportDraft(id: string) {
  return useQuery({
    queryKey: ["import-drafts", id],
    queryFn: async () => {
      const res = await api.imports.drafts[":id"].$get({ param: { id } });
      if (res.status !== 200) throw new Error(`Loading the draft failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}

/** Site Import: a link becomes an Import Draft, or an outcome the Import screen explains. */
export function useSiteImport() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (url: string) => {
      const res = await api.imports.site.$post({ json: { url } });
      return siteImportOutcome(res.status, await res.json().catch(() => null));
    },
    onSuccess: (outcome) => {
      if (outcome.kind !== "draft") return;
      queryClient.setQueryData(["import-drafts", outcome.draft.id], outcome.draft);
      void queryClient.invalidateQueries({ queryKey: ["import-drafts"], exact: true });
    },
  });
}

/** Confirms the draft, as edited, into a Personal Recipe; the draft is gone afterwards. */
export function useConfirmImportDraft(id: string) {
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: RecipeInput) => {
      const res = await api.imports.drafts[":id"].confirm.$post(
        { param: { id }, json: input },
        { headers: { "Accept-Language": language } },
      );
      if (res.status !== 201)
        throw new Error(`Confirming the draft failed with HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: (recipe) => {
      forgetDraft(queryClient, id);
      queryClient.setQueryData(["recipes", recipe.id, language], recipe);
      void queryClient.invalidateQueries({ queryKey: ["recipes"], exact: true });
    },
  });
}

export function useDiscardImportDraft(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const { status }: { status: number } = await api.imports.drafts[":id"].$delete({
        param: { id },
      });
      // 404: already gone, which is what the user wanted.
      if (status !== 204 && status !== 404) {
        throw new Error(`Discarding the draft failed with HTTP ${status}`);
      }
    },
    onSuccess: () => forgetDraft(queryClient, id),
  });
}

function forgetDraft(queryClient: ReturnType<typeof useQueryClient>, id: string) {
  queryClient.removeQueries({ queryKey: ["import-drafts", id] });
  queryClient.setQueryData<ImportDraftSummary[]>(["import-drafts"], (list) =>
    list?.filter((d) => d.id !== id),
  );
  void queryClient.invalidateQueries({ queryKey: ["import-drafts"], exact: true });
}
