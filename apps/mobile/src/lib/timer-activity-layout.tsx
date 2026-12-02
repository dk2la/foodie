import type { LiveActivityFactory } from "expo-widgets";
import type { TimerActivityProps } from "./timer-live-activity";

/**
 * Live Activities are iOS only: Metro picks `timer-activity-layout.ios.tsx` there. Elsewhere
 * there is none, and expo-widgets' Live Activity API is never touched.
 */
export const timerActivity: LiveActivityFactory<TimerActivityProps> | null = null;
