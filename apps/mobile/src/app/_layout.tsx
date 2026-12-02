import "../global.css";
import "@/i18n";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { withErrorReporting } from "../lib/observability";
import { useGuestSession } from "../lib/use-me";

function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <GuestSession />
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </QueryClientProvider>
  );
}

/** First launch: creates the Guest right away and ties crash reports and analytics to them. */
function GuestSession() {
  useGuestSession();
  return null;
}

export default withErrorReporting(RootLayout);
