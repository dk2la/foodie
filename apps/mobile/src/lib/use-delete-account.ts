import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { forgetUser } from "./observability";
import { session } from "./session";

/**
 * Deletes the User, their Household and all their data on the server, then forgets the User in the
 * app and starts over as a fresh Guest. The caller confirms with the user first.
 */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.me.$delete();
      if (!res.ok) throw new Error(`Deleting the account failed with HTTP ${res.status}`);
    },
    onSuccess: async () => {
      forgetUser();
      await session.reset();
      // Cached data and queued offline edits belonged to the deleted User: drop them (the
      // persisted cache follows). Refetching `me` signs in as a new Guest.
      queryClient.getMutationCache().clear();
      await queryClient.resetQueries();
    },
  });
}
