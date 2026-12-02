# Step Timers live in one app-wide store saved on the device

Started Step Timers are kept in one Zustand store (`apps/mobile/src/lib/timers.ts`), not in screen state, so several run in parallel, the Recipe card and Cooking Mode show the same timers, and closing Cooking Mode does not stop them. The store is persisted in MMKV on every change. A running timer is saved as its end time (epoch ms) and a paused one as the time it had left, never as a ticking countdown, so the time stays right after the app is backgrounded, killed or the phone restarts. Timers are keyed by Step id and carry the Recipe title and Step number, so they can be shown away from their Recipe.

The state transitions are plain functions (`apps/mobile/src/lib/step-timers.ts`) and the store is built by a factory that takes its storage, so both are tested without a device.

## Consequences

- Anything else that follows the timers (notifications, Live Activity, the Android ongoing notification) subscribes to the store instead of being called from the UI.
- Saved data is validated on load; malformed entries and timers that finished more than 12 hours ago are dropped.
- Zustand is the app's store for device-only state; server data stays in TanStack Query.
