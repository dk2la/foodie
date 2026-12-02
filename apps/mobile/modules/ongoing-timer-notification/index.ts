import { requireOptionalNativeModule } from "expo";

/**
 * The local Android module behind the ongoing Step Timer notifications (ADR 0034). Absent on iOS
 * and in Expo Go, where it is `null` and the ongoing notification is simply not shown.
 */
type OngoingTimerNotificationModule = {
  /** Shows or replaces the notification for one running Step Timer, counting down to `endsAt`. */
  show(
    stepId: string,
    title: string,
    text: string,
    endsAt: number,
    url: string,
    channelId: string,
  ): void;
  hide(stepId: string): void;
  hideAll(): void;
};

export default requireOptionalNativeModule<OngoingTimerNotificationModule>(
  "OngoingTimerNotification",
);
