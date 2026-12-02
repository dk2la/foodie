import {
  type Conversation,
  type ConversationSummary,
  type MealPlanApplyMode,
  type Proposal,
  toIsoDate,
} from "@foodie/shared";
import { onlineManager, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, streamingFetch } from "./api";
import { sendNutritionistMessage } from "./nutritionist-chat";
import { apiUrl } from "./session";

// Conversations with the Nutritionist (Pro, online only). Reading and deleting them is free;
// sending a message without Pro answers 403 `pro_required`, which opens the paywall (api.ts).

const LIST = ["conversations"];
const one = (id: string) => ["conversations", id];

/** The id of a Conversation that does not exist yet: the first message creates it (ADR 0043). */
export const newConversationId = () => randomUUID();

/** Whether the device is online, as TanStack Query sees it. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  );
}

/** The User's Conversations, most recent first. */
export function useConversations() {
  return useQuery({
    queryKey: LIST,
    queryFn: async () => {
      const res = await api.conversations.$get();
      if (!res.ok) throw new Error(`Loading Conversations failed with HTTP ${res.status}`);
      return (await res.json()).conversations;
    },
  });
}

/** A Conversation with its messages; null while it has none yet (a new one). */
export function useConversation(id: string) {
  return useQuery({
    queryKey: one(id),
    queryFn: async (): Promise<Conversation | null> => {
      const res = await api.conversations[":id"].$get({ param: { id } });
      const status: number = res.status;
      if (status === 404) return null;
      if (status !== 200) throw new Error(`Loading the Conversation failed with HTTP ${status}`);
      return (await res.json()) as Conversation;
    },
  });
}

export function useRenameConversation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (title: string) => {
      const res = await api.conversations[":id"].$patch({ param: { id }, json: { title } });
      if (res.status !== 200) throw new Error(`Renaming failed with HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: (summary) => {
      queryClient.setQueryData<Conversation | null>(one(id), (c) => (c ? { ...c, ...summary } : c));
      void queryClient.invalidateQueries({ queryKey: LIST, exact: true });
    },
  });
}

export function useDeleteConversation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const { status }: { status: number } = await api.conversations[":id"].$delete({
        param: { id },
      });
      // 404: already gone, which is what the user wanted.
      if (status !== 204 && status !== 404) throw new Error(`Deleting failed with HTTP ${status}`);
    },
    onSuccess: () => {
      queryClient.setQueryData<ConversationSummary[]>(LIST, (list) =>
        list?.filter((c) => c.id !== id),
      );
      queryClient.removeQueries({ queryKey: one(id), exact: true });
    },
  });
}

/** A message on its way: the User's text and the reply (with its Proposals) streamed so far. */
export type PendingExchange = { text: string; reply: string; proposals: Proposal[] };

/**
 * Sends messages to the Nutritionist in the Conversation `id` and follows the streamed reply.
 * `error` is the last failure (offline, a refusal or a broken reply), for `aiErrorMessageKey`.
 */
export function useNutritionistChat(id: string) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingExchange | null>(null);
  const [error, setError] = useState<unknown>(null);
  const abort = useRef<AbortController | null>(null);

  // Leaving the screen stops the reply; the API saves what was streamed.
  useEffect(() => () => abort.current?.abort(), []);

  const send = useCallback(
    async (text: string) => {
      if (pending) return;
      setError(null);
      if (!onlineManager.isOnline()) {
        setError(new OfflineError());
        return;
      }
      const controller = new AbortController();
      abort.current = controller;
      setPending({ text, reply: "", proposals: [] });
      try {
        await sendNutritionistMessage({
          fetch: streamingFetch,
          apiUrl,
          conversationId: id,
          text,
          today: toIsoDate(),
          signal: controller.signal,
          onDelta: (reply) => setPending((p) => p && { ...p, reply }),
          onProposal: (proposal) =>
            setPending((p) => p && { ...p, proposals: [...p.proposals, proposal] }),
        });
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure);
      } finally {
        // Show the saved messages before dropping the pending ones, so nothing flickers.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: one(id), exact: true }),
          queryClient.invalidateQueries({ queryKey: LIST, exact: true }),
        ]).catch(() => undefined);
        if (!controller.signal.aborted) setPending(null);
      }
    },
    [id, pending, queryClient],
  );

  return { send, pending, error };
}

/**
 * Confirms or rejects a Proposal of the Conversation `id` (ADR 0061). Only confirming changes
 * anything; the Conversation's copy of the Proposal is updated either way.
 */
export function useDecideProposal(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({
      proposalId,
      action,
      mode,
    }: {
      proposalId: string;
      action: "confirm" | "reject";
      /** How a Meal Plan goes in: next to what is planned, or instead of it. */
      mode?: MealPlanApplyMode;
    }): Promise<Proposal> => {
      const route = api.conversations[":id"].proposals[":proposalId"];
      const res =
        action === "confirm"
          ? await route.confirm.$post({ param: { id, proposalId }, query: mode ? { mode } : {} })
          : await route.reject.$post({ param: { id, proposalId } });
      // 409 already_decided carries the Proposal as it was decided, e.g. on another device.
      if (res.status !== 200 && res.status !== 409) throw new ProposalError(res.status);
      const body = (await res.json()) as { proposal?: Proposal; error?: string };
      if (!body.proposal) throw new ProposalError(res.status, body.error);
      return body.proposal;
    },
    onSuccess: (proposal) => {
      queryClient.setQueryData<Conversation | null>(one(id), (c) =>
        c
          ? {
              ...c,
              messages: c.messages.map((m) => ({
                ...m,
                proposals: m.proposals.map((p) => (p.id === proposal.id ? proposal : p)),
              })),
            }
          : c,
      );
      if (!proposal.result) return;
      // A replacement may save a new Recipe too.
      void queryClient.invalidateQueries({ queryKey: ["recipes"] });
      if (proposal.kind !== "create_recipe") {
        void queryClient.invalidateQueries({ queryKey: ["meal-plan"] });
        // The server rebuilt the Shopping List if the meal is in its range (ADR 0065).
        void queryClient.invalidateQueries({ queryKey: ["shopping-list"] });
      }
    },
  });
}

/** Deciding a Proposal failed; `outdated` when its data changed and it can only be rejected. */
export class ProposalError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`Deciding the Proposal failed with HTTP ${status}${code ? ` (${code})` : ""}`);
  }
}

/** The device is offline: the Nutritionist needs a connection. */
export class OfflineError extends Error {
  constructor() {
    super("The Nutritionist needs a connection");
  }
}
