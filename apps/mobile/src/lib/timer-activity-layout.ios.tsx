import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  bold,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";
import type { ActivityTimer, TimerActivityProps } from "./timer-live-activity";

/**
 * The Step Timers Live Activity: lock screen banner and Dynamic Island. Countdowns are native
 * (`Text(timerInterval:)`), so they tick without the app.
 *
 * The "widget" function is serialized by babel-preset-expo and run inside the widget extension:
 * it may use only @expo/ui SwiftUI components and modifiers and its own props, nothing else
 * from this module (no imports, constants or helpers declared outside it).
 * `timer-activity-layout.test.ts` checks that it runs on its own.
 *
 * `timeUp`: no timer left, or the activity went stale, which means the last running timer ended
 * while the app was not there to update it.
 */
function StepTimersActivity(props: TimerActivityProps, environment: LiveActivityEnvironment) {
  "widget";
  const first = props.timers[0];
  const timeUp = !first || environment.isStale === true;

  const countdown = (timer: ActivityTimer, size: number) => (
    <Text
      timerInterval={{ lower: new Date(timer.from), upper: new Date(timer.to) }}
      countsDown
      pauseTime={timer.paused ? new Date(timer.from) : undefined}
      modifiers={[
        font({ size, weight: "semibold" }),
        monospacedDigit(),
        multilineTextAlignment("trailing"),
      ]}
    />
  );

  const row = (timer: ActivityTimer) => (
    <HStack key={timer.id} spacing={8}>
      <VStack alignment="leading" spacing={0}>
        <Text modifiers={[bold(), lineLimit(1)]}>{timer.title}</Text>
        <Text
          modifiers={[
            font({ textStyle: "caption" }),
            foregroundStyle({ type: "hierarchical", style: "secondary" }),
          ]}
        >
          {timer.paused ? `${timer.step} · ${props.pausedLabel}` : timer.step}
        </Text>
      </VStack>
      <Spacer />
      {countdown(timer, 24)}
    </HStack>
  );

  const timeUpText = (size: number) => (
    <Text modifiers={[font({ size, weight: "semibold" })]}>{props.timeUpLabel}</Text>
  );

  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 14 })]}>
        {timeUp ? timeUpText(20) : props.timers.map(row)}
        {!timeUp && props.more ? (
          <Text
            modifiers={[
              font({ textStyle: "caption" }),
              foregroundStyle({ type: "hierarchical", style: "secondary" }),
            ]}
          >
            {props.more}
          </Text>
        ) : null}
      </VStack>
    ),
    compactLeading: <Image systemName="timer" />,
    compactTrailing:
      timeUp || !first ? (
        <Image systemName="bell.fill" />
      ) : (
        <Text
          timerInterval={{ lower: new Date(first.from), upper: new Date(first.to) }}
          countsDown
          pauseTime={first.paused ? new Date(first.from) : undefined}
          modifiers={[monospacedDigit(), frame({ width: 50 }), multilineTextAlignment("trailing")]}
        />
      ),
    minimal: <Image systemName="timer" />,
    expandedLeading: <Image systemName="timer" modifiers={[font({ size: 24 })]} />,
    expandedTrailing: timeUp || !first ? undefined : countdown(first, 28),
    expandedCenter:
      timeUp || !first ? (
        timeUpText(17)
      ) : (
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={[bold(), lineLimit(1)]}>{first.title}</Text>
          <Text modifiers={[font({ textStyle: "caption" })]}>{first.step}</Text>
        </VStack>
      ),
    expandedBottom:
      timeUp || props.timers.length < 2 ? undefined : (
        <VStack alignment="leading" spacing={4}>
          {props.timers.slice(1).map(row)}
          {props.more ? (
            <Text modifiers={[font({ textStyle: "caption" })]}>{props.more}</Text>
          ) : null}
        </VStack>
      ),
  };
}

/** Starts and finds the Step Timers Live Activity (iOS). See `timer-live-activity-follower.ts`. */
export const timerActivity = createLiveActivity<TimerActivityProps>(
  "StepTimers",
  StepTimersActivity,
);
