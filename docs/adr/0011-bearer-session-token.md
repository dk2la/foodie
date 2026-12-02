# The app sends its session as a Bearer token kept in secure storage

The mobile app does not use cookies. On first launch it calls Better Auth's anonymous sign-in, takes the session token from the `set-auth-token` response header (Better Auth `bearer` plugin), stores it with `expo-secure-store` and sends `Authorization: Bearer <token>` on every API call through the Hono RPC client's `fetch`. Cookies in React Native need extra plumbing (`@better-auth/expo`, origin checks for the app scheme) and add nothing for an app that only talks to its own API.

## Consequences

- A Guest has no way back in except this token, so sessions last a year and are extended on use. Changing `BETTER_AUTH_SECRET` or losing the token (app reinstall) leaves that Guest's data unreachable; linking a sign-in method (#7) is the way out.
- If the API rejects the stored token, the app silently starts a new Guest rather than getting stuck.
- Schema migrations are applied by the deploy workflow before the new API revision goes live, never by the API at startup (two instances could race).
