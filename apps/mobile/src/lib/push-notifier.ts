import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Alert, Platform } from "react-native";
import i18n from "@/i18n";
import { api } from "./api";
import { IMPORTS_CHANNEL, routeFromNotification } from "./push-notifications";
import { storage } from "./storage";
import { shouldExplainNotifications } from "./timer-notifications";

// Remote push notifications (ADR 0055): the device's Expo push token is registered for the
// User, the API pushes through the Expo Push Service, and a tapped push opens its route.

/** The token last registered with the API, so it can be removed when permission goes. */
const TOKEN_KEY = "pushToken";
const EXPLAINED_KEY = "importNotificationsExplained";

const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;

/**
 * Registers this device's push token for the current User, if notifications are allowed. Without
 * permission, a token registered earlier is removed. Needs a real device and the EAS project id.
 * Failures only mean no pushes, so they are logged, never thrown.
 */
export async function registerForPush() {
  if (!Device.isDevice || !projectId) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    const previous = storage.getString(TOKEN_KEY);
    if (!permission.granted) {
      if (previous) {
        await api["push-tokens"].$delete({ json: { token: previous } });
        storage.remove(TOKEN_KEY);
      }
      return;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const res = await api["push-tokens"].$put({ json: { token } });
    if (res.status === 204) storage.set(TOKEN_KEY, token);
  } catch (error) {
    console.warn("Registering for push notifications failed", error);
  }
}

/**
 * Root of the app: registers the device for the signed-in User (again when the User changes,
 * e.g. after account deletion), creates the Android channel, and opens the route of a tapped
 * push, also one that launched the app. Asks for nothing (permission is asked in context).
 */
export function usePushNotifications(userId: string | undefined) {
  useEffect(() => {
    if (userId) void registerForPush();
  }, [userId]);

  useEffect(() => {
    if (Platform.OS === "android") {
      void Notifications.setNotificationChannelAsync(IMPORTS_CHANNEL, {
        name: i18n.t("importNotification.channel"),
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    function open(response: Notifications.NotificationResponse | null) {
      const route = routeFromNotification(response?.notification.request.content.data);
      // Routes are checked by `routeFromNotification`, not by typed routes.
      if (route) router.push(route as never);
    }
    open(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);
}

/**
 * Asks for notification permission in context, when the user starts an AI Import: a short
 * explanation first (once), then the system prompt. Already allowed: makes sure the device is
 * registered. Declining only means no push; the import still shows in Recipes.
 */
export async function askForImportNotifications() {
  const permission = await Notifications.getPermissionsAsync();
  if (permission.granted) return registerForPush();
  const explained = storage.getBoolean(EXPLAINED_KEY) === true;
  if (!shouldExplainNotifications(permission, explained)) return;
  storage.set(EXPLAINED_KEY, true);
  Alert.alert(i18n.t("importNotification.askTitle"), i18n.t("importNotification.askMessage"), [
    { text: i18n.t("importNotification.notNow"), style: "cancel" },
    {
      text: i18n.t("importNotification.allow"),
      onPress: async () => {
        const answer = await Notifications.requestPermissionsAsync();
        if (answer.granted) await registerForPush();
      },
    },
  ]);
}
