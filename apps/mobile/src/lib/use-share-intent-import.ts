import { useRouter } from "expo-router";
import { useShareIntent } from "expo-share-intent";
import { useEffect } from "react";
import { importRouteForShare } from "./share-intent";

/**
 * Starts an import from what another app shared to Foodie App: on Android the app is a share
 * target for text and links (ADR 0054), on iOS a share extension opens it (ADR 0056). Mount once
 * in the root layout. Without the native module
 * (Expo Go, web) it does nothing.
 */
export function useShareIntentImport() {
  const router = useRouter();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  useEffect(() => {
    if (!hasShareIntent) return;
    const route = importRouteForShare(shareIntent);
    resetShareIntent();
    if (route) router.push(route);
  }, [hasShareIntent, shareIntent, resetShareIntent, router]);
}
