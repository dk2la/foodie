import "../global.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { session } from "@/lib/api";

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  // First launch: create the Guest right away rather than on the first screen that calls the API.
  useEffect(() => {
    session.token().catch(() => {
      // Offline or API down: the next API call retries.
    });
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </QueryClientProvider>
  );
}
