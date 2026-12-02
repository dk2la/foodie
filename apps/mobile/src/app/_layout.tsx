import "../global.css";
import "@/i18n";
// Registers the Favorite toggle before the offline queue is restored.
import "@/lib/favorites";

import { Stack } from "expo-router";
import { ShareIntentProvider } from "expo-share-intent";
import { StatusBar } from "expo-status-bar";
import { TimerAlarm } from "@/components/recipe/step-timer";
import { useLanguageSync } from "@/i18n/user-language";
// Registers the Meal Plan's offline mutations before the saved queue is restored.
import "@/lib/meal-plan";
import { OfflineQueryProvider } from "@/lib/offline";
import { useShareIntentImport } from "@/lib/share-intent";
import { withErrorReporting } from "../lib/observability";
import { useGuestSession } from "../lib/use-me";

// A screen opened from a link (a Recipe Link) sits on top of the tabs, so Back leads into the app.
export const unstable_settings = { anchor: "(tabs)" };

function RootLayout() {
  return (
    // Outermost, as expo-share-intent asks: it reads the link the share extension opens with.
    <ShareIntentProvider>
      <OfflineQueryProvider>
        <GuestSession />
        <TimerAlarm />
        <Stack screenOptions={{ headerShown: false }} />
        <SharedImport />
        <StatusBar style="auto" />
      </OfflineQueryProvider>
    </ShareIntentProvider>
  );
}

/** A link or text shared from another app opens Import (ADR 0053). */
function SharedImport() {
  useShareIntentImport();
  return null;
}

/**
 * First launch: creates the Guest right away and ties crash reports, analytics and purchases
 * to them. Then keeps the UI language in step with the one saved on the User.
 */
function GuestSession() {
  useGuestSession();
  useLanguageSync();
  return null;
}

export default withErrorReporting(RootLayout);
