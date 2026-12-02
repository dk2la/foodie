import type { MealPlan, MealSlot } from "@foodie/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { refreshShoppingList } from "./shopping-list";

// Editing the Household's Meal Slots (ADR 0041). Online only: the edits are rare, and a removal
// needs the server's answer about the Planned Meals in the Meal Slot. Every cached Meal Plan week
// holds the Meal Slots, so each edit refreshes them all.

const MEAL_PLAN = ["meal-plan"];

/** The Meal Slot ids with the one at `index` moved `by` places (-1 up, 1 down), clamped. */
export function movedMealSlot(ids: string[], index: number, by: number): string[] {
  const to = Math.min(Math.max(index + by, 0), ids.length - 1);
  const next = [...ids];
  const [id] = next.splice(index, 1);
  if (id !== undefined) next.splice(to, 0, id);
  return next;
}

function useMealSlotMutation<T, R>(
  mutationFn: (input: T) => Promise<R>,
  optimistic?: (plan: MealPlan, input: T) => MealPlan,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: async (input) => {
      if (!optimistic) return;
      await queryClient.cancelQueries({ queryKey: MEAL_PLAN });
      queryClient.setQueriesData<MealPlan>({ queryKey: MEAL_PLAN }, (plan) =>
        plan ? optimistic(plan, input) : plan,
      );
    },
    onSettled: () => {
      // Removing a Meal Slot may remove Planned Meals, which rebuilds the Shopping List (ADR 0063).
      refreshShoppingList();
      return queryClient.invalidateQueries({ queryKey: MEAL_PLAN });
    },
  });
}

export function useAddMealSlot() {
  return useMealSlotMutation(async (name: string): Promise<MealSlot> => {
    const res = await api["meal-slots"].$post({ json: { name } });
    if (res.status !== 201) throw new Error(`Adding a Meal Slot failed with HTTP ${res.status}`);
    return res.json();
  });
}

export function useRenameMealSlot() {
  return useMealSlotMutation(
    async ({ id, name }: { id: string; name: string }) => {
      const res = await api["meal-slots"][":id"].$patch({ param: { id }, json: { name } });
      if (res.status !== 200)
        throw new Error(`Renaming a Meal Slot failed with HTTP ${res.status}`);
    },
    (plan, { id, name }) => ({
      ...plan,
      mealSlots: plan.mealSlots.map((s) => (s.id === id ? { ...s, name } : s)),
    }),
  );
}

export function useReorderMealSlots() {
  return useMealSlotMutation(
    async (ids: string[]) => {
      const res = await api["meal-slots"].order.$put({ json: { ids } });
      if (res.status !== 200)
        throw new Error(`Reordering Meal Slots failed with HTTP ${res.status}`);
    },
    (plan, ids) => ({
      ...plan,
      mealSlots: plan.mealSlots.map((s) => ({ ...s, position: ids.indexOf(s.id) })),
    }),
  );
}

/**
 * Removes a Meal Slot. `plannedMeals` says what happens to the Planned Meals in it; without it a
 * Meal Slot that has some is kept and the answer is "ask" with their number.
 */
export function useRemoveMealSlot() {
  return useMealSlotMutation(
    async ({
      id,
      ...query
    }: {
      id: string;
      plannedMeals?: "delete" | "move";
      to?: string;
    }): Promise<{ status: "removed" } | { status: "ask"; plannedMeals: number }> => {
      const res = await api["meal-slots"][":id"].$delete({ param: { id }, query });
      if (res.status === 204) return { status: "removed" };
      if (res.status === 409) {
        const body = await res.json();
        if (body.error === "meal slot has planned meals") {
          return { status: "ask", plannedMeals: body.plannedMeals };
        }
      }
      throw new Error(`Removing a Meal Slot failed with HTTP ${res.status}`);
    },
  );
}
