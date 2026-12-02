# Running Step Timers on Android are shown by a small local Expo module

On Android every running Step Timer gets its own ongoing notification (Recipe title, Step number) whose remaining time counts down live while the app is in the background or killed. Tapping it opens Cooking Mode for the timer's Recipe. Like the end notifications (ADR 0032) it follows the timer store (ADR 0028): a pure diff (`apps/mobile/src/lib/timer-ongoing.ts`) says which timers to show or hide, so starting, restarting or resuming shows one, pausing or cancelling hides it.

expo-notifications can make a notification sticky but cannot show a countdown, so the text would freeze as soon as JavaScript stops. The countdown comes from Android itself: a chronometer counting down to the timer's end (`setUsesChronometer` + `setChronometerCountDown`) and `setTimeoutAfter` so the notification removes itself when the time is up, when the end notification takes over. That is a few lines of Kotlin, so they live in a local Expo module (`apps/mobile/modules/ongoing-timer-notification`, Android only, autolinked) instead of a dependency: Notifee would do it too, but it is a large library with its own foreground service and release cadence for one notification call.

No foreground service is used: the chronometer and the timeout run in the system, the app does no work in the background, and no Play foreground-service declaration is needed.

## Consequences

- Each running timer is its own notification (each with a live countdown and its own timeout); Android groups them when there are several. Paused timers are not shown.
- Notifications go to a low-importance channel ("Running Step Timers"), so they never sound; the end notification keeps the high-importance channel.
- Without notification permission (asked in context, ADR 0032) nothing is shown. When permission is granted, running timers are shown at once.
- On Android 14+ users can swipe an ongoing notification away; it comes back only when that timer changes.
- On Android 7 (API 24-25) `setTimeoutAfter` is missing, so a finished timer's notification stays (counting below zero) until the timer is dismissed in the app.
- The tap opens `foodie://recipes/cook/<recipeId>` at the Recipe's own Servings, not the Servings chosen before.
- iOS and Expo Go have no native module; the follower is a no-op there.
- The Kotlin is not compiled locally. On the first Android EAS build, check: the build compiles the module; starting a timer shows the notification with a countdown; it keeps counting with the app backgrounded and after it is killed; pausing or cancelling removes it; it disappears when the time is up; a tap opens Cooking Mode; nothing is shown before permission is granted.
