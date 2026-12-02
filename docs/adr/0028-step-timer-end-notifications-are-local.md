# Step Timer end notifications are local and follow the timer store

When a Step Timer ends while the app is in the background, the user gets a local notification (expo-notifications) scheduled on the device for the timer's end time, naming the Recipe and Step. No push server is involved: the end time is known when the timer starts, and it works offline. The notifier subscribes to the timer store (ADR 0027) and schedules or cancels by Step id, so pausing or cancelling a timer cancels its notification and resuming schedules it again; the UI never calls it directly.

Notification permission is asked in context, the first time a Step Timer starts, after a short explanation, never at launch. The explanation is shown once; declining it or the system prompt only means no notifications, and timers keep working in the app (with vibration while it is open).

## Consequences

- On Android the notification uses best-effort delivery (no exact-alarm permission), so under Doze it may arrive somewhat late; exact alarms would need a Play policy exception.
- The Live Activity and the Android ongoing notification can follow the same store the same way.
