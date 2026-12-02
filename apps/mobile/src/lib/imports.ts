import type { ImportDraftSummary, ImportJob, RecipeInput } from "@foodie/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { aiRefusal } from "./ai-errors";
import { api } from "./api";
import { IMPORT_JOB_POLL_MS, siteImportOutcome } from "./import-draft";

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

/**
 * AI Import from pasted text (Pro or a Trial Import): starts an import job written in the UI
 * language. `sourceUrl`, the page or video the text was copied from, becomes the Recipe's
 * Source. A 403 `pro_required` shows the paywall in the API client; a Quota or AI Budget
 * refusal throws `AiRefusedError`.
 */
export function useStartAiImport() {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ text, sourceUrl }: { text: string; sourceUrl?: string }) => {
      const res = await api.imports.ai.text.$post(
        { json: { text, sourceUrl } },
        { headers: { "Accept-Language": i18n.language } },
      );
      if (res.status !== 202) {
        throw aiRefusal(res.status) ?? new Error(`AI Import failed with HTTP ${res.status}`);
      }
      return res.json();
    },
    // A Trial Import may have been taken.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
}

/**
 * AI Import from a YouTube, TikTok or Instagram link (Pro or a Trial Import): the worker reads the video's
 * description and subtitles in the background. Refusals as for `useStartAiImport`.
 */
export function useStartVideoImport() {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (url: string) => {
      const res = await api.imports.ai.video.$post(
        { json: { url } },
        { headers: { "Accept-Language": i18n.language } },
      );
      if (res.status !== 202) {
        throw aiRefusal(res.status) ?? new Error(`Video import failed with HTTP ${res.status}`);
      }
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["import-jobs"], exact: true });
      // A Trial Import may have been taken.
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

/**
 * The Household's recent AI Imports: processing, failed, and ready ones whose draft waits.
 * Asked about again every few seconds while one is processing; a newly ready one brings its
 * Import Draft into the drafts list.
 */
export function useImportJobs() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["import-jobs"],
    queryFn: async () => {
      const res = await api.imports.ai.jobs.$get();
      if (res.status !== 200) throw new Error(`Loading imports failed with HTTP ${res.status}`);
      const { jobs } = await res.json();
      const known = queryClient.getQueryData<ImportJob[]>(["import-jobs"]) ?? [];
      const newlyReady = jobs.some(
        (job) =>
          job.status === "ready" &&
          known.some((before) => before.id === job.id && before.status !== "ready"),
      );
      if (newlyReady)
        void queryClient.invalidateQueries({ queryKey: ["import-drafts"], exact: true });
      return jobs;
    },
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.status === "processing") ? IMPORT_JOB_POLL_MS : false,
  });
}

/** Removes a finished AI Import from the list; a ready one's draft stays until reviewed. */
export function useDismissImportJob() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (id: string) => {
      const { status }: { status: number } = await api.imports.ai.jobs[":id"].$delete({
        param: { id },
      });
      if (status !== 204 && status !== 404) {
        throw new Error(`Dismissing the import failed with HTTP ${status}`);
      }
      return id;
    },
    onSuccess: (id) => {
      queryClient.setQueryData<ImportJob[]>(["import-jobs"], (jobs) =>
        jobs?.filter((job) => job.id !== id),
      );
    },
  });
}

/** An AI Import job, asked about again every few seconds while it is processing. */
export function useImportJob(id: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["import-jobs", id],
    enabled: id !== null,
    queryFn: async () => {
      const res = await api.imports.ai.jobs[":id"].$get({ param: { id: id ?? "" } });
      if (res.status !== 200)
        throw new Error(`Loading the import job failed with HTTP ${res.status}`);
      const job = await res.json();
      // A new draft is waiting for review; the list of imports shows the job as finished.
      if (job.status !== "processing") {
        void queryClient.invalidateQueries({ queryKey: ["import-drafts"], exact: true });
        void queryClient.invalidateQueries({ queryKey: ["import-jobs"], exact: true });
      }
      // A failed import gives its Trial Import back.
      if (job.status === "failed") void queryClient.invalidateQueries({ queryKey: ["me"] });
      return job;
    },
    refetchInterval: (query) =>
      query.state.data?.status === "processing" || query.state.data === undefined
        ? IMPORT_JOB_POLL_MS
        : false,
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
