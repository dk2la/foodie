# Offline edits carry the device time; the server keeps the latest

ADR 0004 resolves conflicts last-write-wins. "Last" is when the user made the edit on the device, not when the request reached the server: an edit queued offline for hours must not overwrite one made later on another device. So every offline-capable edit sends a `changedAt` timestamp, the server stores it next to the value and applies an edit only if it is newer than the stored one. A `changedAt` in the future (wrong device clock) is treated as the server's now, so one bad clock can't lock a value.

On the device, `apps/mobile/src/lib/offline` owns the mechanics: the TanStack Query cache and paused mutations are persisted to MMKV, `expo-network` tells TanStack Query when the device is offline, and each offline-capable mutation is registered once with `registerOfflineMutation` (its function is a default for its key, because functions can't be saved to disk and must exist before the queue is restored). Mutations with the same key are sent one at a time, in order.

## Consequences

- Each synced value needs a `..._changed_at` column (or one per row for lists like Shopping List checkmarks).
- A value nobody chose yet (e.g. the language the app picked from the system settings) is sent dated at the epoch, so any real choice wins over it.
- Cached queries are discarded when the app version changes, so a stale cache shape never reaches new code. Queued mutations are kept (see the note below).

## Note: offline edits across an app update

The PRD promises edits sync "when the connection returns", and an app update can land before that. So a version change drops only the cached queries; paused mutations (Shopping Item checkmarks, Meal Plan edits and the other offline-capable edits) are restored and sent. Their variables are request payloads, so the server routes keep accepting the previous app version's payloads: a change to an offline mutation's route stays backward compatible for at least one release (add optional fields, don't remove or rename them). Replaying an edit is safe because `changedAt` last-write-wins ignores an edit older than the stored one, and adding a Planned Meal or a manual Shopping Item uses a client-made id, so a replay finds it already there.
