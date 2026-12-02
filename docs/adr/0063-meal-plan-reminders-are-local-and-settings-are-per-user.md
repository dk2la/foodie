# Meal Plan reminders are local notifications; notification settings are kept per User

The PRD's remaining notifications are "Your Meal Plan starts tomorrow — is your shopping list ready?" (on by default), meal reminders and "Next week's Meal Plan isn't set up yet" (both off by default). All three depend only on the Meal Plan and a local time, so the device schedules them as local notifications (expo-notifications, like Step Timers, ADR 0032) from the Meal Plan weeks it has cached: this week and the next two, loaded at launch and whenever the app comes to the foreground. They are scheduled again whenever those weeks, the settings or the UI language change, so their text is in the UI language and a Planned Meal added offline is reminded of too.

- "Plan starts tomorrow" fires at the chosen time (18:00 by default) the day before a day with Planned Meals that follows a day without any, and opens the Shopping List.
- A meal reminder fires on each day for each Meal Slot that has Planned Meals, at that Meal Slot's time (set per Meal Slot; by default 08:00 breakfast, 13:00 lunch, 16:00 snack, 19:00 dinner, 12:00 for a Meal Slot the user added), naming its Recipes.
- "Next week's Meal Plan isn't set up yet" fires on Sunday at the chosen time when the whole coming week is known to have no Planned Meals.

A day in a week the device hasn't loaded counts as unknown, never as empty. At most 40 reminders are scheduled at once, the soonest first (iOS keeps 64 pending local notifications, and Step Timers need some). Reminder times are on 15-minute steps between 06:00 and 22:00: these are the quiet hours, so nothing the app schedules fires at night. Step Timer and AI Import notifications are the end of something the user started, so they are not held back.

Notification settings — a switch per type and the reminder times — belong to the User (`notification_settings`, one row per User, `ON DELETE CASCADE`, ADR 0017; no row means the defaults in `@foodie/shared`). The app keeps a copy in MMKV, so the settings apply offline and from launch; a change is saved on the device at once and sent with `PUT /notification-settings` now or once online (offline queue, last write wins), and the server's copy is taken at launch unless a change is still queued. The Step Timer switch is applied on the device; the AI Import switch is applied by the API: `notify` (ADR 0057) sends a message only if the User has its type on.

## Considered options

- Remote pushes from a server schedule (Cloud Scheduler calling an authenticated endpoint every 15 minutes, which finds Users due a reminder in their time zone): the server sees edits from every device, but it needs the User's time zone kept current, a scheduler job and its authentication, push permission and a token, and it does not work offline. With one Member per Household, the device that plans also has the Meal Plan. Can be added later behind the same settings if shared Households need it.
- A separate quiet-hours setting: reminders already fire only at times the user picks, so a range of allowed times is enough.

## Consequences

- No Cloud Scheduler job and no owner setup.
- Reminders follow the device's clock and time zone; after travelling they move to the new local time once the app is opened.
- A device that has not been opened for a while still fires what it scheduled from the Meal Plan it last saw, and schedules nothing beyond the three weeks it loaded.
- A User with two devices gets the reminders on each of them.
- Without notification permission nothing is scheduled. Permission is still asked in context: when a Step Timer starts, an AI Import starts, or a switch is turned on in the notification settings.
