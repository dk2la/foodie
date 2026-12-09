import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { api } from "./api";
import { clearNotificationSettings } from "./notification-settings";
import { forgetUser } from "./observability";
import { forgetDeviceAnswers } from "./onboarding";
import { session } from "./session";
import { endLiveActivities } from "./timer-live-activity-follower";
import { hideOngoingTimers } from "./timer-ongoing-notifier";
import { timerStore } from "./timers";

/**
 * Deletes the User, their Household and all their data on the server, then forgets the User in the
 * app and starts over as a fresh Guest. The caller confirms with the user first.
 */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.me.$delete();
      if (!res.ok) throw new Error(`Deleting the account failed with HTTP ${res.status}`);
    },
    onSuccess: async () => {
      forgetUser();
      await forgetDeviceState();
      await session.reset();
      // Cached data and queued offline edits belonged to the deleted User: drop them (the
      // persisted cache follows). Refetching `me` signs in as a new Guest.
      queryClient.getMutationCache().clear();
      await queryClient.resetQueries();
    },
  });
}

/**
 * Drops what the deleted User left on the device outside the query cache: Step Timers with their
 * Live Activity and ongoing notifications, scheduled reminders, notification settings, and
 * onboarding answers kept without health consent.
 */
async function forgetDeviceState() {
  timerStore.getState().clear();
  hideOngoingTimers();
  clearNotificationSettings();
  forgetDeviceAnswers();
  await Promise.allSettled([
    endLiveActivities(),
    Notifications.cancelAllScheduledNotificationsAsync(),
    Notifications.dismissAllNotificationsAsync(),
  ]);
}
