import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "./api";
import { identifyUser } from "./observability";

/** The current User and their Household. The first call on a device creates a Guest. */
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

/** Starts the session on launch and identifies the User (opaque id only) to Sentry and PostHog. */
export function useGuestSession() {
  const userId = useMe().data?.user.id;
  useEffect(() => {
    if (userId) identifyUser(userId);
  }, [userId]);
}
