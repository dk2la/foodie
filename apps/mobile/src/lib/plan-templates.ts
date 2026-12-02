import type {
  AppliedPlanTemplate,
  ApplyPlanTemplate,
  PlanTemplate,
  SavePlanTemplate,
} from "@foodie/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { queryClient } from "./offline";
import { refreshShoppingList } from "./shopping-list";

// The Household's Plan Templates (ADR 0055). Online only, like Meal Slot edits: saving reads the
// server's Meal Plan and applying writes many Planned Meals at once. The list stays in the
// persisted query cache for viewing offline.

const TEMPLATES = ["plan-templates"];
const refreshTemplates = () => queryClient.invalidateQueries({ queryKey: TEMPLATES });

export function usePlanTemplates() {
  return useQuery({
    queryKey: TEMPLATES,
    queryFn: async (): Promise<PlanTemplate[]> => {
      const res = await api["plan-templates"].$get();
      if (res.status !== 200) {
        throw new Error(`Loading Plan Templates failed with HTTP ${res.status}`);
      }
      return (await res.json()).planTemplates;
    },
  });
}

/** Saves a date range of the Meal Plan; "nothing planned" when the range is empty. */
export function useSavePlanTemplate() {
  return useMutation({
    networkMode: "always",
    mutationFn: async (input: SavePlanTemplate): Promise<PlanTemplate | "nothing planned"> => {
      const res = await api["plan-templates"].$post({ json: input });
      if (res.status === 201) return res.json();
      if (res.status === 400 && (await res.json()).error === "nothing planned") {
        return "nothing planned";
      }
      throw new Error(`Saving a Plan Template failed with HTTP ${res.status}`);
    },
    onSettled: refreshTemplates,
  });
}

export function useRenamePlanTemplate() {
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      const res = await api["plan-templates"][":id"].$patch({ param: { id }, json: { name } });
      if (res.status !== 200) {
        throw new Error(`Renaming a Plan Template failed with HTTP ${res.status}`);
      }
    },
    onSettled: refreshTemplates,
  });
}

export function useDeletePlanTemplate() {
  return useMutation({
    networkMode: "always",
    mutationFn: async (id: string) => {
      const res = await api["plan-templates"][":id"].$delete({ param: { id } });
      if (res.status !== 204) {
        throw new Error(`Deleting a Plan Template failed with HTTP ${res.status}`);
      }
    },
    onSettled: refreshTemplates,
  });
}

/**
 * Applies a template from a start date. Every cached Meal Plan week is refetched, since the dates
 * can span several, and so is the Shopping List, which the server rebuilds when the dates fall in
 * its range (ADR 0063).
 */
export function useApplyPlanTemplate() {
  return useMutation({
    networkMode: "always",
    mutationFn: async ({
      id,
      ...json
    }: ApplyPlanTemplate & { id: string }): Promise<AppliedPlanTemplate> => {
      const res = await api["plan-templates"][":id"].apply.$post({ param: { id }, json });
      if (res.status !== 200) {
        throw new Error(`Applying a Plan Template failed with HTTP ${res.status}`);
      }
      return res.json();
    },
    onSettled: () => {
      refreshShoppingList();
      return queryClient.invalidateQueries({ queryKey: ["meal-plan"] });
    },
  });
}
