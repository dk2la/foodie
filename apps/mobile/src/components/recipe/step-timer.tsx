import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, Vibration, View } from "react-native";
import { formatClock } from "@/lib/recipe-steps";
import { msLeft, type StepTimerLabel, type StepTimer as Timer, timerList } from "@/lib/step-timers";
import { followTimersWithLiveActivity } from "@/lib/timer-live-activity-follower";
import { askForTimerNotifications, followTimersWithNotifications } from "@/lib/timer-notifier";
import { followTimersWithOngoingNotification } from "@/lib/timer-ongoing-notifier";
import { timerStore, useTimers } from "@/lib/timers";

/** The current time, ticking while `active` so countdowns move. */
function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [active]);
  return now;
}

function TimerButton({
  title,
  onPress,
  large = false,
}: {
  title: string;
  onPress: () => void;
  large?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="rounded-full border border-neutral-300 px-4 py-2 dark:border-neutral-700"
    >
      <Text className={`${large ? "text-xl" : "text-base"} text-black dark:text-white`}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Pause/Resume, or Dismiss once time is up. */
function PauseOrDismiss({
  stepId,
  timer,
  done,
  large,
}: {
  stepId: string;
  timer: Timer;
  done: boolean;
  large?: boolean;
}) {
  const { t } = useTranslation();
  const { pause, resume, cancel } = timerStore.getState();
  if (done)
    return (
      <TimerButton
        large={large}
        title={t("recipeCard.dismissTimer")}
        onPress={() => cancel(stepId)}
      />
    );
  return timer.state === "running" ? (
    <TimerButton large={large} title={t("recipeCard.pauseTimer")} onPress={() => pause(stepId)} />
  ) : (
    <TimerButton large={large} title={t("recipeCard.resumeTimer")} onPress={() => resume(stepId)} />
  );
}

/**
 * One Step's timer from the app-wide Step Timers: a start button, then a countdown that can be
 * paused, resumed and cancelled. It keeps running when the user leaves the screen.
 */
export function StepTimer({
  stepId,
  seconds,
  label,
  large = false,
}: {
  stepId: string;
  seconds: number;
  label: StepTimerLabel;
  large?: boolean;
}) {
  const { t } = useTranslation();
  const timer = useTimers((s) => s.timers[stepId]);
  const now = useNow(timer?.state === "running");

  if (!timer) {
    return (
      <Pressable
        accessibilityRole="button"
        testID="step-timer-start"
        onPress={() => {
          timerStore.getState().start(stepId, label, seconds);
          void askForTimerNotifications();
        }}
        className="self-start rounded-full border border-neutral-300 px-4 py-2 dark:border-neutral-700"
      >
        <Text className={`${large ? "text-xl" : "text-base"} text-black dark:text-white`}>
          ⏱ {t("recipeCard.startTimer", { duration: formatClock(seconds) })}
        </Text>
      </Pressable>
    );
  }

  const left = msLeft(timer, now) / 1000;
  const done = left <= 0;
  return (
    <View className="flex-row flex-wrap items-center gap-3">
      <Text
        accessibilityLiveRegion="polite"
        testID="step-timer-clock"
        className={`${large ? "text-5xl" : "text-2xl"} font-semibold tabular-nums ${
          done
            ? "text-red-600"
            : timer.state === "paused"
              ? "text-neutral-500"
              : "text-black dark:text-white"
        }`}
      >
        {done ? t("recipeCard.timerDone") : formatClock(left)}
      </Text>
      <PauseOrDismiss large={large} stepId={stepId} timer={timer} done={done} />
      {done ? null : (
        <TimerButton
          large={large}
          title={t("recipeCard.cancelTimer")}
          onPress={() => timerStore.getState().cancel(stepId)}
        />
      )}
    </View>
  );
}

/**
 * Every started Step Timer except the one shown on screen, so the user sees all of them from any
 * Step. Tapping one calls `onOpen` with its Step id, e.g. to go to that Step.
 */
export function RunningTimers({
  exceptStepId,
  recipeId,
  onOpen,
}: {
  exceptStepId?: string;
  /** Timers of this Recipe omit its title. */
  recipeId: string;
  onOpen?: (stepId: string, timer: Timer) => void;
}) {
  const { t } = useTranslation();
  const timers = useTimers((s) => s.timers);
  const list = timerList(timers, Date.now()).filter(([id]) => id !== exceptStepId);
  const now = useNow(list.length > 0);
  if (!list.length) return null;

  return (
    <View className="gap-2">
      {list.map(([stepId, timer]) => {
        const left = msLeft(timer, now) / 1000;
        const done = left <= 0;
        const step = t("recipeForm.step", { number: timer.stepNumber });
        return (
          <View
            key={stepId}
            className="flex-row items-center gap-3 rounded-2xl bg-neutral-100 px-4 py-2 dark:bg-neutral-900"
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => onOpen?.(stepId, timer)}
              className="flex-1"
            >
              <Text numberOfLines={1} className="text-sm text-neutral-500">
                {timer.recipeId === recipeId ? step : `${timer.recipeTitle} · ${step}`}
              </Text>
              <Text
                className={`text-xl font-semibold tabular-nums ${
                  done
                    ? "text-red-600"
                    : timer.state === "paused"
                      ? "text-neutral-500"
                      : "text-black dark:text-white"
                }`}
              >
                {done ? t("recipeCard.timerDone") : formatClock(left)}
              </Text>
            </Pressable>
            <PauseOrDismiss stepId={stepId} timer={timer} done={done} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * Vibrates whenever a running Step Timer reaches its end while the app is open, wherever the
 * user is, and keeps end notifications scheduled (and, on Android, running timers in an ongoing
 * notification) for when it is not. Mounted once at the root.
 */
export function TimerAlarm() {
  const timers = useTimers((s) => s.timers);
  useEffect(() => followTimersWithNotifications(), []);
  useEffect(() => followTimersWithLiveActivity(), []);
  useEffect(() => followTimersWithOngoingNotification(), []);
  useEffect(() => {
    const now = Date.now();
    const alarms = Object.values(timers).flatMap((t) =>
      t.state === "running" && t.endsAt > now
        ? [setTimeout(() => Vibration.vibrate([0, 500, 300, 500]), t.endsAt - now)]
        : [],
    );
    return () => {
      for (const alarm of alarms) clearTimeout(alarm);
    };
  }, [timers]);
  return null;
}
