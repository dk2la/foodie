import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** The current User and their Household. */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const res = await api.me.$get();
      if (!res.ok) throw new Error(`Loading the current User failed with HTTP ${res.status}`);
      return res.json();
    },
  });
}
