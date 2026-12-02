import "../global.css";
import "@/i18n";

import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { withErrorReporting } from "../lib/observability";
import { queryClient } from "../lib/query-client";
import { useGuestSession } from "../lib/use-me";

function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <GuestSession />
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </QueryClientProvider>
  );
}

/** First launch: creates the Guest right away and ties crash reports, analytics and purchases to them. */
function GuestSession() {
  useGuestSession();
  return null;
}

export default withErrorReporting(RootLayout);
