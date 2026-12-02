import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  notificationSettingsSchema,
} from "@foodie/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { HttpError, queryClient, registerOfflineMutation } from "./offline";
import { storage } from "./storage";

// Notification settings (ADR 0063): the device keeps its copy in MMKV, so reminders and Step Timer
// notifications follow it offline and from launch. A change is saved on the device at once and
// sent to the server now or once online; the server's copy is taken on launch unless a change is
// still waiting to be sent.

const KEY = "notificationSettings";
const SAVE = ["notification-settings", "save"];

const listeners = new Set<() => void>();
let cached: NotificationSettings | null = null;

/** The settings on this device; the defaults until the User or the server set any. */
export function getNotificationSettings(): NotificationSettings {
  if (cached) return cached;
  const saved = storage.getString(KEY);
  const parsed = saved ? notificationSettingsSchema.safeParse(JSON.parse(saved)) : null;
  cached = parsed?.success ? parsed.data : DEFAULT_NOTIFICATION_SETTINGS;
  return cached;
}

function keepOnDevice(settings: NotificationSettings) {
  cached = settings;
  storage.set(KEY, JSON.stringify(settings));
  for (const listener of listeners) listener();
}

/** Forgets the settings on this device, e.g. after the account is deleted: the defaults apply. */
export function clearNotificationSettings() {
  cached = null;
  storage.remove(KEY);
  for (const listener of listeners) listener();
}

/** Calls `listener` after the settings change; returns the unsubscribe function. */
export function subscribeNotificationSettings(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

registerOfflineMutation<NotificationSettings>(queryClient, SAVE, {
  mutationFn: async (settings) => {
    const res = await api["notification-settings"].$put({ json: settings });
    if (!res.ok) throw new HttpError("Saving notification settings", res.status);
  },
});

/** The settings and a function that changes some of them, on the device now and on the server. */
export function useNotificationSettings() {
  const settings = useSyncExternalStore(subscribeNotificationSettings, getNotificationSettings);
  const { mutate } = useMutation<unknown, Error, NotificationSettings>({ mutationKey: SAVE });
  const change = (patch: Partial<NotificationSettings>) => {
    const next = { ...getNotificationSettings(), ...patch };
    keepOnDevice(next);
    mutate(next);
  };
  return [settings, change] as const;
}

/** Takes the User's settings from the server once per User, unless a change is waiting. */
export function useNotificationSettingsSync(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api["notification-settings"].$get();
        if (!res.ok || cancelled) return;
        const parsed = notificationSettingsSchema.safeParse(await res.json());
        if (parsed.success && queryClient.isMutating({ mutationKey: SAVE }) === 0) {
          keepOnDevice(parsed.data);
        }
      } catch {
        // Offline: the device's copy stays.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);
}
