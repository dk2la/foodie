import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, Vibration, View } from "react-native";
import { formatClock } from "@/lib/recipe-steps";
import { NO_TIMERS, type StepTimers, startTimer, stopTimer } from "@/lib/step-timers";

/** The Step Timers of one screen, kept across Steps so a timer runs on while the user moves on. */
export function useStepTimers() {
  const [timers, setTimers] = useState<StepTimers>(NO_TIMERS);
  const start = useCallback(
    (stepId: string, seconds: number) =>
      setTimers((t) => startTimer(t, stepId, seconds, Date.now())),
    [],
  );
  const stop = useCallback((stepId: string) => setTimers((t) => stopTimer(t, stepId)), []);
  return { timers, start, stop };
}

/**
 * One Step's timer: a start button, then a countdown that vibrates when time is up.
 * `endsAt` is the Step's entry in `StepTimers`, undefined while stopped.
 */
export function StepTimer({
  seconds,
  endsAt,
  onStart,
  onStop,
  large = false,
}: {
  seconds: number;
  endsAt: number | undefined;
  onStart: () => void;
  onStop: () => void;
  large?: boolean;
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const running = endsAt !== undefined;
  const left = running ? (endsAt - now) / 1000 : seconds;
  const done = running && left <= 0;

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [running]);

  useEffect(() => {
    if (done) Vibration.vibrate([0, 500, 300, 500]);
  }, [done]);

  const label = large ? "text-xl" : "text-base";

  if (!running) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onStart}
        className="self-start rounded-full border border-neutral-300 px-4 py-2 dark:border-neutral-700"
      >
        <Text className={`${label} text-black dark:text-white`}>
          ⏱ {t("recipeCard.startTimer", { duration: formatClock(seconds) })}
        </Text>
      </Pressable>
    );
  }

  return (
    <View className="flex-row items-center gap-3">
      <Text
        accessibilityLiveRegion="polite"
        className={`${large ? "text-5xl" : "text-2xl"} font-semibold tabular-nums ${
          done ? "text-red-600" : "text-black dark:text-white"
        }`}
      >
        {done ? t("recipeCard.timerDone") : formatClock(left)}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          Vibration.cancel();
          onStop();
        }}
        className="rounded-full border border-neutral-300 px-4 py-2 dark:border-neutral-700"
      >
        <Text className={`${label} text-black dark:text-white`}>{t("recipeCard.stopTimer")}</Text>
      </Pressable>
    </View>
  );
}
