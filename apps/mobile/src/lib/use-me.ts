import { useQuery } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { identifyUser } from "./observability";
import { getStoreSaysPro, startPurchases, subscribeStoreSaysPro } from "./purchases";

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

/** Whether the User has Pro: the API says so, or the store does right after a purchase. */
export function useIsPro(): boolean {
  const serverSaysPro = useMe().data?.user.isPro === true;
  const storeSaysPro = useSyncExternalStore(subscribeStoreSaysPro, getStoreSaysPro);
  return serverSaysPro || storeSaysPro;
}

/** AI Imports left without Pro; null for Pro, while AI Import is free, or before the User has loaded. */
export function useTrialImportsLeft(): number | null {
  const me = useMe().data;
  const isPro = useIsPro();
  return me && !isPro && !me.user.freeFeatures.includes("ai-import")
    ? me.user.trialImportsLeft
    : null;
}

/**
 * Starts the session on launch, identifies the User (opaque id only) to Sentry and PostHog,
 * and ties store purchases to the User.
 */
export function useGuestSession() {
  const userId = useMe().data?.user.id;
  useEffect(() => {
    if (!userId) return;
    identifyUser(userId);
    startPurchases(userId).catch((error: unknown) => {
      console.warn("RevenueCat did not start", error);
    });
  }, [userId]);
}
