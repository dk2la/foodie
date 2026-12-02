import "../global.css";
import "@/i18n";
// Registers the Favorite toggle before the offline queue is restored.
import "@/lib/favorites";

import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { TimerAlarm } from "@/components/recipe/step-timer";
import { useLanguageSync } from "@/i18n/user-language";
// Registers the Meal Plan's offline mutations before the saved queue is restored.
import "@/lib/meal-plan";
import { OfflineQueryProvider } from "@/lib/offline";
import { withErrorReporting } from "../lib/observability";
import { usePushNotifications } from "../lib/push-notifier";
import { useGuestSession, useMe } from "../lib/use-me";
import { useShareIntentImport } from "../lib/use-share-intent-import";

// A screen opened from a link (a Recipe Link) sits on top of the tabs, so Back leads into the app.
export const unstable_settings = { anchor: "(tabs)" };

function RootLayout() {
  return (
    <OfflineQueryProvider>
      <GuestSession />
      <TimerAlarm />
      <ShareIntentImport />
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </OfflineQueryProvider>
  );
}

/**
 * First launch: creates the Guest right away and ties crash reports, analytics and purchases
 * to them. Then keeps the UI language in step with the one saved on the User, and registers
 * the device for push notifications.
 */
function GuestSession() {
  useGuestSession();
  useLanguageSync();
  usePushNotifications(useMe().data?.user.id);
  return null;
}

/** A link or text shared from another app opens Import (ADR 0054). */
function ShareIntentImport() {
  useShareIntentImport();
  return null;
}

export default withErrorReporting(RootLayout);
