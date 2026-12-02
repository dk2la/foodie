# No on-device database

Offline support comes from the TanStack Query cache persisted in MMKV plus an offline mutation queue; conflicts are resolved last-write-wins. SQLite and sync engines (PowerSync etc.) were rejected as overkill: users are almost always online, and offline is only needed for already opened recipes, Cooking Mode and Shopping List checkmarks.

## Consequences

- Without a network, only previously loaded data is available.
- Once shared Households arrive, concurrent edits to one Shopping List are resolved last-write-wins, which is enough for checkmarks; if it stops being enough, we'll revisit.
