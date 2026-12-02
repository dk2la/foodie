import Ionicons from "@expo/vector-icons/Ionicons";
import {
  mealReminderTime,
  type NotificationType,
  REMINDER_HOURS,
  shiftedReminderTime,
  toIsoDate,
  weekStart,
} from "@foodie/shared";
import * as Notifications from "expo-notifications";
import { Stack } from "expo-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { mealSlotName, useMealPlanWeek } from "@/lib/meal-plan";
import { useNotificationSettings } from "@/lib/notification-settings";
import { rescheduleReminders } from "@/lib/plan-notifier";
import { reminderDate } from "@/lib/plan-reminders";
import { registerForPush } from "@/lib/push-notifier";

/** Notification settings (ADR 0063): a switch per type and the times of the reminders. */
export default function NotificationsScreen() {
  const { t } = useTranslation();
  const [settings, change] = useNotificationSettings();
  const permission = useNotificationPermission();
  const week = useMealPlanWeek(weekStart(toIsoDate()));
  const slots = [...(week.data?.mealSlots ?? [])].sort((a, b) => a.position - b.position);

  /** Turning a type on asks for permission if the system still would. */
  const toggle = (type: NotificationType, on: boolean) => {
    change({ [type]: on });
    if (on) void permission.ask();
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("notificationSettings.title") }} />
      <ScrollView
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-4 p-4 pb-8"
      >
        {permission.status === "denied" && (
          <View className="gap-3 rounded-2xl bg-neutral-100 p-4 dark:bg-neutral-900">
            <Text className="text-base text-black dark:text-white">
              {t("notificationSettings.systemOff")}
            </Text>
            <Button
              variant="secondary"
              title={t("notificationSettings.openSystemSettings")}
              onPress={() => void Linking.openSettings()}
            />
          </View>
        )}
        <Row
          label={t("notificationSettings.stepTimer")}
          value={settings.stepTimer}
          onChange={(on) => toggle("stepTimer", on)}
        />
        <Row
          label={t("notificationSettings.planStartsTomorrow")}
          hint={t("notificationSettings.planStartsTomorrowHint")}
          value={settings.planStartsTomorrow}
          onChange={(on) => toggle("planStartsTomorrow", on)}
        >
          <TimeStepper
            label={t("notificationSettings.at")}
            minute={settings.planStartsTomorrowAt}
            onChange={(planStartsTomorrowAt) => change({ planStartsTomorrowAt })}
          />
        </Row>
        <Row
          label={t("notificationSettings.importReady")}
          value={settings.importReady}
          onChange={(on) => toggle("importReady", on)}
        />
        <Row
          label={t("notificationSettings.mealReminder")}
          hint={t("notificationSettings.mealReminderHint")}
          value={settings.mealReminder}
          onChange={(on) => toggle("mealReminder", on)}
        >
          {slots.map((slot) => (
            <TimeStepper
              key={slot.id}
              label={mealSlotName(slot, t)}
              minute={mealReminderTime(settings, slot)}
              onChange={(minute) =>
                change({ mealTimes: { ...settings.mealTimes, [slot.id]: minute } })
              }
            />
          ))}
        </Row>
        <Row
          label={t("notificationSettings.nextWeekPlan")}
          hint={t("notificationSettings.nextWeekPlanHint")}
          value={settings.nextWeekPlan}
          onChange={(on) => toggle("nextWeekPlan", on)}
        >
          <TimeStepper
            label={t("notificationSettings.sundayAt")}
            minute={settings.nextWeekPlanAt}
            onChange={(nextWeekPlanAt) => change({ nextWeekPlanAt })}
          />
        </Row>
        <Text className="text-sm text-neutral-500">
          {t("notificationSettings.quietHours", {
            from: timeText(REMINDER_HOURS.from),
            to: timeText(REMINDER_HOURS.to),
          })}
        </Text>
      </ScrollView>
    </>
  );
}

/** A minute of the day as the device shows times, e.g. "6:00 PM" or "18:00". */
function timeText(minute: number): string {
  return reminderDate("2026-01-01", minute).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function Row({
  label,
  hint,
  value,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (on: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <View className="gap-3 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-1">
          <Text className="text-base font-medium text-black dark:text-white">{label}</Text>
          {hint ? <Text className="text-sm text-neutral-500">{hint}</Text> : null}
        </View>
        <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
      </View>
      {value ? children : null}
    </View>
  );
}

function TimeStepper({
  label,
  minute,
  onChange,
}: {
  label: string;
  minute: number;
  onChange: (minute: number) => void;
}) {
  const { t } = useTranslation();
  const step = (by: number, icon: keyof typeof Ionicons.glyphMap, a11y: string) => {
    const next = shiftedReminderTime(minute, by);
    const disabled = next === minute;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={() => onChange(next)}
        className={disabled ? "opacity-30" : ""}
      >
        <Ionicons name={icon} size={24} color="#737373" />
      </Pressable>
    );
  };
  return (
    <View className="flex-row items-center gap-3">
      <Text className="flex-1 text-base text-black dark:text-white">{label}</Text>
      {step(-1, "remove-circle-outline", t("notificationSettings.earlier", { label }))}
      <Text className="min-w-20 text-center text-base font-medium text-black dark:text-white">
        {timeText(minute)}
      </Text>
      {step(1, "add-circle-outline", t("notificationSettings.later", { label }))}
    </View>
  );
}

/**
 * The system's notification permission, checked again when the app comes back (the user may
 * have changed it in system settings). `ask` shows the system prompt if it still can.
 */
function useNotificationPermission() {
  const [status, setStatus] = useState<"granted" | "askable" | "denied" | null>(null);
  const check = useCallback(async () => {
    const p = await Notifications.getPermissionsAsync();
    setStatus(p.granted ? "granted" : p.canAskAgain ? "askable" : "denied");
    return p;
  }, []);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check().then(() => rescheduleReminders());
    });
    return () => sub.remove();
  }, [check]);

  const ask = async () => {
    const p = await check();
    if (p.granted || !p.canAskAgain) return;
    const answer = await Notifications.requestPermissionsAsync();
    await check();
    if (!answer.granted) return;
    void registerForPush();
    rescheduleReminders();
  };

  return { status, ask };
}
