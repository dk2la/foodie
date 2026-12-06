import { onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import Constants from "expo-constants";
import * as Network from "expo-network";
import type { ReactNode } from "react";
import { storage } from "../storage";
import { createOfflineClient } from "./client";

export { HttpError, registerOfflineMutation } from "./client";

// The app's one QueryClient, persisted to MMKV. A new app version starts with no cached
// data but keeps the edits queued offline.
export const { queryClient, persistOptions } = createOfflineClient(
  {
    getItem: (key) => storage.getString(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => void storage.remove(key),
  },
  { appVersion: Constants.expoConfig?.version ?? "" },
);

// Queries and mutations pause while the device is offline and resume when it reconnects.
onlineManager.setEventListener((setOnline) => {
  const subscription = Network.addNetworkStateListener((state) => {
    setOnline(state.isConnected !== false);
  });
  return () => subscription.remove();
});

/** Provides `queryClient`; restores the saved cache, then sends mutations queued while offline. */
export function OfflineQueryProvider({ children }: { children: ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={() => queryClient.resumePausedMutations()}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
