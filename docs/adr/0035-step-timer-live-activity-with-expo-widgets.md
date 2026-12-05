# The Step Timer Live Activity is built with expo-widgets

On iOS, running Step Timers show in one Live Activity (lock screen and Dynamic Island). It is built with `expo-widgets`, Expo's own SDK 58 package: its config plugin adds the WidgetKit extension target (`ExpoWidgetsTarget`) and App Group at prebuild, and the layout is written in TypeScript with `@expo/ui` SwiftUI components (a function marked `"widget"`, `apps/mobile/src/lib/timer-activity-layout.ios.tsx`). No Swift is kept in the repo and no `ios/` folder is committed, so the app stays managed (CNG). Countdowns use SwiftUI `Text(timerInterval:)`, so they tick on the lock screen without the app running and without push updates.

Like the end notifications (ADR 0032), the Live Activity follows the timer store (`timer-live-activity-follower.ts`); the UI never calls it. What it shows is a pure function of the timers (`timer-live-activity.ts`).

- One Live Activity for all timers, not one per timer: the Dynamic Island shows only one or two activities, and Apple limits how many an app may run. It lists up to three timers, the one ending soonest first (that one is in the compact Dynamic Island), plus "+N more". Paused timers show frozen.
- The activity's stale date is when the last running timer ends; the layout then says "time's up", since the suspended app cannot update it. When the app runs again (foreground, or the next store change) it ends the activity: with "time's up" kept on the lock screen for the system default time if a timer finished, or at once if the timers were cancelled.
- No ActivityKit push (no `enablePushNotifications`): the countdown needs none, and it would need an APNs server.
- iOS only. Metro picks the `.ios.tsx` layout on iOS; elsewhere the follower does nothing, and if the user turned Live Activities off, starting one fails quietly. The Android ongoing notification is separate.

Considered: `@bacons/apple-targets` (target from Swift files in the repo, but needs our own native module to call ActivityKit), `expo-live-activity` (fixed template, slower release cadence), a hand-written local Expo module and config plugin (most code to maintain).

## Consequences

- The iOS build has a second target with its own bundle identifier (`<app id>.ExpoWidgetsTarget`) and the App Group `group.<app id>`; both follow `ios.bundleIdentifier` in `app.config.ts`. EAS creates their credentials (listed in `extra.eas.build.experimental.ios.appExtensions` by the plugin).
- The layout function runs in the widget extension's own JS runtime: it may use only `@expo/ui` components and modifiers and its props, so all text arrives translated in the props. `timer-activity-layout.test.ts` compiles it as Metro does and runs it with only those globals.
- Only an EAS build proves the native side; see `docs/mobile-builds.md` (Live Activity check).
